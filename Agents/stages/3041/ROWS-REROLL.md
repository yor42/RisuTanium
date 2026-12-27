# Kept rerolls after the update to 0.1.6 (#3041), 2026-12-27

Refs #3041. Docs only; no application code changed. This tests what #2961 changed (PR #3011 reads the new form, PR #3018 writes it): a reply that was rerolled away keeps its own copy of the long-term memory, and the candidate stores those copies in a new, shared form. The ticket session ran and judged the Node and Windows rows itself; a separate runner did the phone row and this session judged it. All data is synthetic.

Raw evidence stays in scratch under `%TEMP%\risu-b715\rel016rows\` and is not committed; the paths below are relative to that folder. "Session output" marks an observation that was printed during the run and not saved as a file.

| Step | Node server | Windows | Note 9 |
|---|---|---|---|
| 1. Baseline made in 0.1.5 | done | done | done |
| 2. Update, then open, reroll, swipe, branch, edit, restart | **PASS** | **PASS** | **PASS** |
| 3. `.rtb` and `.bin` out and into an empty profile | **PASS** | **PASS** | **PASS** |
| 4. 0.1.5 over the converted data, then the candidate again | **PASS** | **PASS** | **PASS** |
| 5. Stored size before and after | reported below | reported below | reported below |

No kept reply or memory was lost or changed, and no other defect was found. The library has no images or other assets, so these rows say nothing about them.

## Inputs

| Item | Value |
|---|---|
| Candidate | `160e51bcbf5eb7051ff8739137187fb47480ddd5`. Its version still reads 0.1.5, because the version had not been raised |
| Old version | 0.1.5 = `038304591f51e0bbe7e0d302856b61277c7170df` |
| Windows builds | Local, unsigned, with the test identifier `io.github.yor42.rel016rows`. SHA-256 of the exe: 0.1.5 `4b1cc30740a27a3154f5ed9b69e8788ce2851266f11066bc5338012b75ac92bc`, candidate `dd1f7343a732bcd6ca1972411ffcda804b19d6af8b7e5cca6ddbe3a6d3885ed7` |
| Android builds | Debug builds with one local debug signature and versionCode 1005 in both. SHA-256: 0.1.5 `83778cae889ef79659c896d168b3e3916c630b35d0b25857c8878c322fd426de`, candidate `945238ecc50433d9812d2f4584892e0d338413d5b11e5dc065c6038e072caa7b` |
| Node server | Each version's own server code and web build, one server at a time on `127.0.0.1`, in Chrome |
| Library | `fx/lib-6761.bin`, 5582644 bytes, SHA-256 `b5b2ff9cae9a017d3cade55716374127d45ca911aabbe7d7afaa831a6c708d81`. The phone used the same library with another mock port (`fx/lib-6273.bin`) |

| Character | Messages shown | Kept replies | Kept replies with their own memory | Summaries |
|---|---|---|---|---|
| R16 V3 (HypaV3) | 199 | 31 | 27 | 26 |
| R16 V2 (HypaV2, Korean text) | 199 | 31 | 27 | 26 |
| R16 Plain (ordinary chat) | 59 | 19 | 15 | 0 |
| R16 Quiet (HypaV3, Korean text; opened, never changed) | 199 | 29 | 25 | 26 |
| R16 Heavy (long HypaV3 chat) | 999 | 159 | 155 | 159 |

The library's kept replies were made with the app's own function for setting a reply aside. In 0.1.5 more were added with the app's reroll button, and new turns were sent; a local mock model answered. The mock's log shows the memory in the requests (`evidence/mock.log`).

How the comparison works: the saved data was copied from disk and decoded with the app's own reader. A script then looked up every message, every kept reply and every memory of the first state in the second one, with their contents (`tools/cmp.mjs`). To prove that the script notices a loss, five copies were damaged on purpose: one changed HypaV3 summary, one changed HypaV2 summary, one changed reply, one missing reply, and two memories swapped. It failed all five (`evidence/controls.txt`). The script does not compare the order or placement of kept replies or anything outside messages and memories; a changed shown memory is only noted, and no run printed such a note. All comparisons are in `evidence/compare.txt`.

## Steps 1 and 2: update and use

| Check | Node server | Windows | Note 9 |
|---|---|---|---|
| Baseline in 0.1.5 | 1939 messages and 260 memories in five chats | 1940 messages and 261 memories | 1940 messages and 261 memories |
| All five chats opened in the candidate | Same messages and memories; still stored in the old form | same | same |
| Kept replies reached by swiping (V3, V2, Plain, two rows of Heavy), start of each text compared with the stored one | V3 53, V2 70 (some rows twice), Plain 26, last two rows of Heavy 7; none wrong | V3 51, V2 53, Plain 26, last two rows of Heavy 7; none wrong. One row of V3 and one of V2 was skipped by the script; the V2 row was walked later, the V3 row was not | V3 53, V2 55, Plain 26, last two rows of Heavy 7; none wrong |
| Rerolls, edits, a branch and a new turn in the branch | worked | worked | worked |
| Compared with the baseline afterwards | Everything of the baseline is there, unchanged | same | same |
| Restart | Last rows swiped again, none wrong | V2 rows swiped again, none wrong | Last rows swiped again, none wrong |

A chat moves to the new form at its first reroll, swipe or branch, not when it is opened (MC-16683). R16 Quiet was only opened and stayed in the old form next to the converted chats. That is the expected mixed state.

A swipe walk reaches the kept replies next to the messages now shown. Kept replies inside a branch that is not shown were covered by the data comparison only. On the PC the swipe counts are session output; for the phone they are in `ph/s/result.md`. Editing was tried on R16 V3, R16 V2 and R16 Plain; the branch on R16 V3.

## Step 3: backups

**`.rtb`**: the restored profile holds every message, kept reply and memory of the source, on all three platforms.

**`.bin`**: before it writes anything, the app names the five chats and how many replies it leaves out, and says that replies the conversation continued from become extra chats. What the file holds for upstream:

- Each chat as it is shown, with its current memory, equal to the source.
- One extra chat, "(Branch)", for each kept reply that the conversation had continued from: 11 on Node, 12 on Windows, 12 on the phone. Each holds its messages and the memory of that kept reply, plus one marker message that names the chat it came from.
- No field of the kept-reply format: the data restored from the file holds neither the replies nor their stored memories in the fork's own form, and no longer asks for the new form. The file itself was not decoded separately.
- The other kept replies are left out, as the warning says: 254 on Node (V3 29, V2 31, Plain 16, Quiet 23, Heavy 155), 257 on Windows and on the phone (30, 33, 16, 23 and 155).

A second question says that usage statistics and model prices are left out. The files were not opened in upstream RisuAI itself. Evidence: `evidence/bin-node.txt`, `evidence/bin-win.txt`, `evidence/bin-phone.txt`.

## Step 4: the old version over converted data

0.1.5 was started twice over the converted data. It showed only "이 데이터에는 더 최신 RisuTanium이 필요합니다" with the text that it had not opened or changed anything, and a reload button (`shots/win-refuse1.png`, `ph/s/a9a.png`).

- Windows: all 383 files of the data folder were identical afterwards (`snap/win-4a.sha`, `win-4b.sha`).
- Note 9: all 1234 files that the state copy reads (the `store2` folder, its commit and sweep keys, `consent` and `derived`) were identical after both starts. The state copy does not read the other files of the app.
- Node server: every saved data file was identical. Two bookkeeping files of the server differ: `__revisions.log` was folded into `__revisions.json`, which the server does at each start. The new file equals the old one plus its log (`snap/node-4a`, `node-4b`).

The candidate then opened the data again with everything in place.

This is the behaviour MC-16681 accepted: after a chat with kept replies and memory is changed, older versions cannot open the data or restore an `.rtb` made from it, and the release notes must say so. Restoring a candidate `.rtb` in 0.1.5 was not tried.

## Step 5: stored size

| | Node server | Windows | Note 9 |
|---|---|---|---|
| Current data in 0.1.5 | 17944931 bytes | 18050305 bytes | 18050282 bytes |
| Current data after use in the candidate, with more rerolls in it | 4050536 bytes | 4060954 bytes | 4061166 bytes |
| Whole save folder in 0.1.5 | 19839121 bytes | 20150092 bytes | 20319019 bytes |
| Whole save folder after use in the candidate | 26695193 bytes | 22987324 bytes | 32134939 bytes |

The current data shrinks to less than a quarter. **The folder itself does not get smaller at first; it grew here.** The app keeps up to 20 earlier states as restore points, and some of those still hold the old form. The space comes back as they are replaced, which was not waited for. On the phone it held six of them and was 58% larger than before. On the phone, the profile restored from `.rtb` took about 4.1 MB (two restore points). The phone figures count only the `store2`, `consent` and `derived` files and the keys. (`evidence/sizes.txt`, `evidence/folders.txt`)

## The phone row

Note 9 `29f3cde9193f7ece`, Wi-Fi off, model answers over `adb reverse` from the mock on the PC. Each install was checked by reading the installed APK's hash back. The first install met a build with another signature; it was uninstalled once, as MC-3874 allows. After the update the app opened directly on the last chat, without a notice. Details and screenshots: `ph/s/result.md`; comparisons repeated by this session: `evidence/compare-phone.txt`.

- Most steps were pressed by script through the page. Real taps were used for opening chats, one step back and forward in both versions, and one reroll in the candidate.
- The swipe script stopped twice, because the app unloads rows far from the screen while it runs. The runner's copy loads such a row again; the comparison in it is unchanged.
- Right after the `.bin` restore, the first state copy listed three files that were gone when it read them. The copy 15 s later was complete, and nothing was missing in the saved data. The likely cause is the app's clean-up after a restore; this was not traced.
- The phone's main log has no crash of the app. The events log was not read.

## Upstream RisuAI on the same PC

Counted before the first start and after the last one of the Windows row (session output): `%LOCALAPPDATA%\RisuAI` 5 files, 71009542 bytes; `%LOCALAPPDATA%\co.aiclient.risu` 739 files, 288754671 bytes; `%APPDATA%\co.aiclient.risu` 238697 files, 23035639249 bytes. Counts, sizes and latest write times were the same.

## Not checked

- The signed install over the published 0.1.5. These are local builds; the signed one comes on the draft.
- The sync folder pull of a converted chat between two PCs, which stays with #2587.
- Opening the `.bin` in upstream RisuAI.
- SupaMemory and ChroMemory chats, group chats, and real libraries. HypaV3 and HypaV2 were covered.
- The time at which the save folder becomes smaller.
- The skipped row of R16 V3 on Windows by swiping; its stored content was compared and is equal.
- Images, inlays and other assets: the library has none.
- Restoring a candidate `.rtb` in 0.1.5, and an `.rtb` with a password.
- One run per platform.

An independent check (`doc-verifier`) of an earlier text of this record confirmed 25 of 34 claims, asked for corrections to 7 and could not verify 2, which are now marked as session output; no verdict changed. The corrections are in this text and were not checked again.

## State left behind

- The phone was cleared and released with a clean census (session output); the candidate debug build stays installed.
- `%TEMP%\risu-b715\rel016-keytest\RisuTanium.exe` is a copy of the candidate for the maintainer's run with a real key, as lane A asked. Its data folder `io.github.yor42.rel016rows` did not exist when it was handed over (session output).
- No server, browser, app or mock of this run is still running.

## Device rows (MC-2713)

| Row | Gating | Platform | Build | Profile and data | Verdict |
|---|---|---|---|---|---|
| DV-3041-RR-N kept rerolls after the update | 0.1.6 release | Node server on the PC, Chrome | 0.1.5 to `160e51bcb`, local builds | synthetic, scratch folder | PASS |
| DV-3041-RR-W the same | 0.1.6 release | PC desktop, x64 | 0.1.5 to `160e51bcb`, local builds | synthetic, own test identifier | PASS |
| DV-3041-RR-A the same | 0.1.6 release | Note 9 | 0.1.5 to `160e51bcb`, debug builds | synthetic, empty profile at start | PASS |
