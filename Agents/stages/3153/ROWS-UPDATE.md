# Update test 0.1.6 to 0.1.7 (#3153), 2026-12-31

Refs #3153. Local builds with synthetic data, before any release build. The ticket session ran and judged the rows itself. Raw evidence stays in scratch under `%TEMP%\risu-b715\rel017rows\` and is not committed; paths below are relative to that folder. "Session output" marks an observation that was printed and not saved.

| Step | Node server | Windows | Note 9 |
|---|---|---|---|
| 1. Profile made in 0.1.6 | done | open | open |
| 2. Update: everything stored is the same | **PASS** | open | open |
| 3. Use in 0.1.7, new kinds of data | **PASS** | open | open |
| 4. 0.1.6 over the data of 0.1.7, then 0.1.7 again | **PASS** | open | open |
| 5. Short repeat on the final commit, with unset toggles | open | open | open |

## Inputs

| Item | Value |
|---|---|
| Old version | 0.1.6 = `85fd31b7515d5160669dc6b57cedb9a1ce72e2ae` |
| Candidate of the Node row | `f6ca1c8ae2a5a79dcbb4792a12b19fb0cf6fe7cd` (main `25825dd87` with the version raised) |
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
