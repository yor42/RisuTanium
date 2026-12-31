# Update test 0.1.6 to 0.1.7 (#3153), 2026-12-31

Refs #3153. Local builds with synthetic data, before any release build. The ticket session ran the Node and Windows rows, a separate runner ran the phone row, and this session judged all of them. Raw evidence stays in scratch under `%TEMP%\risu-b715\rel017rows\` and is not committed; paths below are relative to that folder. "Session output" marks an observation that was printed and not saved.

| Step | Node server | Windows | Note 9 |
|---|---|---|---|
| 1. Profile made in 0.1.6 | done | done | done |
| 2. Update: everything stored is the same | **PASS** | **PASS** | **PASS** |
| 3. Use in 0.1.7, new kinds of data | **PASS** | **PASS** | **PASS** |
| 4. 0.1.6 over the data of 0.1.7, then 0.1.7 again | **PASS** | **PASS** | **PASS** |
| Backups (`.rtb`, `.bin`) restored | not run | **PASS**, across both versions | **PASS**, in 0.1.7 only |
| 5. Short repeat on the final commit, with unset toggles | **PASS** | **PASS** | **PASS** |

## Inputs

| Item | Value |
|---|---|
| Old version | 0.1.6 = `85fd31b7515d5160669dc6b57cedb9a1ce72e2ae` |
| Candidate of the Node row | `f6ca1c8ae2a5a79dcbb4792a12b19fb0cf6fe7cd` (main `25825dd87` with the version raised) |
| Candidate of the Windows row | `b3f59aab3c09a1ca91a38d36f35173692fc1ba15` (with #3155), debug build, own identifier, SHA-256 `e478e674555d4187a8c17262f69a974801154f1562aaa0f561f5d4d416d70c06` |
| Final code (step 5) | `854cf894bf11cb2c319ba6416185a8dd3fa5a36c`, with `main` at the freeze (`20d4249b5`); later commits of this branch change only documents. Windows debug build SHA-256 `f24843a746425c9d067b32e8a29752962ee43a27c5f4bb7622a9b828ea665d90`, Android debug build `4b81531b7b6206d24324ab6a3f48dabeef8479b62f6e213f62ab906c9df794e3` |
| Android builds | Debug builds with one local debug signature. SHA-256: 0.1.6 (versionCode 1006) `33dc262063bb20691b65e8d8c158d795b11c87e8e3a367ce7fcef862f2c1b738`, candidate `b3f59aab3` (1007) `8ff42baba3a46a6737cf4e3c56c069084df910731f867d5e7500fad61479725b` |
| Base profile | `fx/common015.rtb`, SHA-256 `58ed186b938c329c0a04788eaee3f07f873c491b1f6f0fd2094110e58a6817de`, the common profile of the 0.1.6 rows |
| Added in 0.1.6 (`tools/fixture016.sh`) | 6 tool rounds per reply, a daily schedule with tools, files and "Pause and ask me", a weekday and a weekly schedule, own limits (2000 tokens, 7 minutes, 12 runs a day), a module with four toggles that were never set, three rerolls in each of two memory chats |

The profile then holds 52 characters, 10 modules, 7 conversations, 2 workspaces, an assistant with a note, 5 schedule entries, and two chats of 199 messages with 35 kept replies each, in the shared form.

**How the comparison works.** The save folder was copied and decoded with the app's own reader. `tools/cmpall.mjs` compares every field of the two states, `tools/cmp.mjs` every message, kept reply and memory. To prove that the first one notices a loss, seven copies were damaged on purpose, and it failed all seven (`evidence/controls-cmpall.txt`). It does not compare picture bytes; the list of files does.

## Node server

Each version's own server and web build, one at a time on `127.0.0.1`, in Chrome, with a local mock model. A real schedule runner was paired in 0.1.6 and then stopped, so no scheduled run was carried out.

| Check | Observed | Evidence |
|---|---|---|
| Update | No value gone or changed. One new value: `attachedImageSize` 1024, the old fixed size. No file gone; the only changed files are the commit of the store and the revision log of the server | `evidence/n1-base.json`, `n1-updated.json` |
| Kept replies and memories | All there and equal; 11 replies in each memory chat reached by swiping, none wrong | session output |
| Schedules and limits | The three schedules stay on, with the same next times. The limits are 2000, 7 and 12, and "Late start" shows 15 | session output |
| Use in 0.1.7 | Rerolls, an edit and a Utility reply worked. Made new: an hourly and a monthly schedule (one with "Delete files" and "Change characters and settings"), 0 runs a day for no limit, late start 60, auto-approve for an assistant. Every difference to the state before comes from these steps | `evidence/n1-used.json` |
| 0.1.6 over it | Opens. No stored value changed, and no data file. The two new schedules show "This run was made by a newer version of the app", and the limit of 0 shows as 1 | `evidence/n1-back1.json`, `shots/n1back-runs.png` |
| 0.1.7 again, after two rerolls in 0.1.6 | Both new schedules are on, the limit is 0, late start is 60, and auto-approve is kept. All messages, kept replies and memories of the baseline are there | `evidence/n1-again.json` |

**Seen:** after a server is ended hard, the new one cannot save schedules for about 3 minutes, because it waits for the lock of the old one. The card then says "Couldn't turn the scheduled run on. Try again." The settings page names the reason. This is the documented wait, and 0.1.6 has it too.

**A mistake of the test:** in a first try, the script pressed "New reply" about 900 times, because it did not know the button of the newer chat screen. That profile was thrown away.

## Windows

Debug builds of both versions with the identifier `io.github.yor42.rel017rows`, one at a time, with a local mock model. The profile is the `.rtb` backup of the 0.1.6 Node profile, restored in 0.1.6. Then six rerolls, three schedules switched on, and the limits set to 2000 tokens, 7 minutes and 12 runs a day.

| Check | Observed | Evidence |
|---|---|---|
| Update | No value gone or changed; one new value, `attachedImageSize` 1024. No file gone; the commit file of the store changed and two store files are new. The schedule file of the device is unchanged, the three schedules stay on, the limits are kept | `evidence/w2-base.json`, `w2-updated.json` |
| Use in 0.1.7 | 28 kept replies reached by swiping, none wrong. Rerolls, an edit, a Utility reply, an hourly and a monthly schedule with the new permissions, 0 runs a day, late start 60, auto-approve of file changes for an assistant. All messages, kept replies and memories of the profile are there | `evidence/w2-used.json` |
| 0.1.6 over it | Opens. No value and no file changed. The limit of 0 shows as 1 | `evidence/w2-back.json`, session output |
| 0.1.7 again | No value changed. The limit is 0, late start is 60, and auto-approve and the new schedules are kept | `evidence/w2-again.json` |
| `.rtb` across versions | 0.1.6 file in 0.1.7, and 0.1.7 file in 0.1.6: no value gone or changed | `evidence/w3-rtb16in17.json`, `w3-rtb17in16.json` |
| `.bin` across versions | Each file restored in both versions gives the same data (0.1.7 adds only `attachedImageSize` to the file of 0.1.6). All 3803 shown messages (100 chats) are there and equal. The warning before the export names what is left out | `evidence/w3-bin*.json` |

After a restore, every schedule waits until it is turned on again, and the limits are the default ones: they belong to the device and are in no backup. 0.1.6 does the same.

**Not covered:** no scheduled run was due, so none was carried out. The sync folder was not used. The restored `.bin` files were compared for all values between the versions, and with the source only for messages and counts.

**Two mistakes of the test:** a first comparison passed because the 0.1.7 build did not exist yet, so the old data was compared with itself; it was deleted. A first update run had no switched-on schedule and no own limits, so it was repeated with them.

## Note 9

Phone `29f3cde9193f7ece`, Wi-Fi off, model answers over `adb reverse` from the mock on the PC. The profile is the 0.1.6 Windows profile with another mock port (`fx/phone016.rtb`), restored in 0.1.6, with two schedules switched on and the same limits. Details and screenshots: `ph/s/result.md`. This session repeated the comparisons.

| Check | Observed |
|---|---|
| Update | No value gone or changed; one new value, `attachedImageSize`. The schedule file is identical, both schedules stay on. The app opens on the last chat without a dialog |
| Use in 0.1.7 | 32 kept replies reached by swiping, none wrong. Rerolls, an edit, a Utility reply, an hourly and a monthly schedule, 0 runs a day, late start 60. All messages, kept replies and memories are there. All nine model requests carried the right key, so the stored keys still work after the update |
| 0.1.6 over it (`install -r -d`, which users cannot do) | Opens. No value changed, the schedule file is identical. The two new schedules show "This run was made by a newer version of the app.", the limit of 0 shows as 1 |
| 0.1.7 again | No value changed; all four schedules are on, the limits are 2000, 7, 0 and 60 |
| `.rtb` into an empty profile | Everything equal except the two connection keys, which the phone encrypts anew at each restore |
| `.bin` into an empty profile | All 3803 shown messages (100 chats) are there and equal. What is missing is what the question before the export names |

- **Seen, and the same in 0.1.6:** each time a schedule is saved, the phone says "This connection can't be used for scheduled runs", because of the local mock address (inferred). A `.bin` restore builds the connections anew, with other internal numbers and another name; what points to them is changed with them.
- **New in 0.1.7:** the page of the scheduled runs says that the phone may hold them back in the background, with a button to the app settings. The button was not pressed.
- The main log has no crash of the app. The events log was not read.
- Right after a restore, a first state copy twice met files that the app was just removing; the copy 20 s later was complete.
- **Not covered:** the `.rtb` of 0.1.7 in 0.1.6, a scheduled run that comes due, and the approval notice of #3050, which is step 5 of A1 in `PRECHECKS.md`.

## Step 5: short repeat on the final code

The same start data as in the first round, updated with the builds of `854cf894b`.

| Check | Node server | Windows | Note 9 |
|---|---|---|---|
| Update | No value gone or changed, one new value (`attachedImageSize`) | The same; the schedule file is identical, the limits are 2000, 7 and 12 | The same as on Windows. The app opens on the last chat without a dialog |
| Toggles that were never set (#3151), in the request to the mock | checkbox with a default 1; the others `0`, `0` and empty. 0.1.6 sent `null` | the same | the same; 0.1.6 sent `null` in the same run |
| Short use | Replies; one reply of 400 words over the WebSocket of the server (`ws` 8.23.4), complete to the last word | 13 kept replies reached by swiping, none wrong; one reroll | 14 kept replies, none wrong; one reroll, a Utility reply, an hourly schedule, 0 runs a day. Nothing lost |
| 0.1.6 over it, then 0.1.7 again | No value changed, both times. On disk only the revision log of the server was folded into its file | No value and no file changed, both times | No value changed, both times; the schedule file is identical, the limit of 0 and the hourly schedule are kept |

Evidence: `evidence/n2-*.json`, `n2-ws.txt`, `w4-*.json`, `mock6311.log`; for the phone `ph2/s/result.md`, where this session repeated the comparisons.

The WebSocket is used only with "Local network mode (experimental)" and response streaming on, for a model server in the local network.

**Seen, and the same in 0.1.6 (that code did not change):** on this WebSocket route, Stop ends the reply in the app, but once the reply has begun the request to the local model server goes on until the server has finished. The model server therefore keeps working on a reply nobody reads. No saved data is touched. On the usual route the same Stop ended the request. Left for issue #3160, not changed in 0.1.7.
