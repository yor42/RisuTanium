# Live check of #2699: two pages on one Node server (2026-12-25)

Working tree over `268b07e4d` with S1 to S5, A1 and the locales, before Gate 2. Synthetic data only.

## Setup
- `server/node/server.cjs` (port 6530, own `save/`) behind the Vite dev server (6531, own cache folder), `mock-openai.mjs` (9531), and two Chrome instances with separate profiles started by `launch-chrome.mjs` (P 9532, Q 9533). No production build: the rows ran on the dev server.
- The server has no paired schedule runner, so the test script changed the `/api/caps` answer to `scheduleRunner: true`, which opens Utility on a Node page. No OS stub was used.
- Setup steps, conversations and most changes on P are calls to the app's own store functions. Replies on Q in LV1 to LV4, and the replies on P in LV7 and on both pages in LV10, are real sends against the mock model. The dialog was answered by clicking its buttons.
- In LV8 and LV9 the workspace file was written with `commitWorkspaceChange`, not by a reply. In LV7 and LV10 a reply wrote it through `write_file`, after "Allow once".
- The loopback proxy refused only Chrome's own background hosts (Google). No request to RisuAI, Realm or another community service.

## Results

| Row | Seen | Verdict |
|---|---|---|
| LV1 | No question while Q streamed. Then one row "Conversation: X both", keep both selected, with the note. The server's commit file did not change for 3 s while the dialog was open | PASS |
| LV2 | Both pages list "X both (Copy)" with Q's reply, directly before "X both" with P's version. Q's view stayed on the original. P showed no message. Q's next send in it worked and reached P | PASS |
| LV3 keep mine | P's open view changed to Q's version with no message | PASS |
| LV4 keep theirs | Q shows P's version; "half typed" was still in the composer | PASS |
| LV5 | One dialog, three rows: "Conversation: ...", "Side chat with Mira: ...", "Mira: chat Chat 1". Keep both for all: three copies. Both pages held the same lists. After a reload the conversation lists were equal (checked in the run with two rows) | PASS |
| LV6 | No commit for 20 s afterwards (same two-row run) | PASS |
| LV7 | Q listed the new file with no message and did not stop saving; the half-typed rule name was still in the form | PASS |
| LV8 | The row appeared with no reload prompt; after Apply Q has P's file and the copy | PASS |
| LV9 | P took the conversation, the copy and Q's file with no message | PASS |
| LV10 | The page that saved second stopped saving, started today's automatic `.bin` export, and after that was declined showed today's reload prompt (MC-16345) | PASS (behaviour as ruled) |

No page error or exception was logged on either page in any row.

## Discarded runs
- LV5, first two runs: the script edited the character chat without opening the character. A character that is not selected is not tracked for saving, and one not opened since the last reload is a placeholder, so those edits were made outside what the app supports. The third run opened the character with `changeChar` on both pages and is the one reported for the three rows.
- LV4, first two runs: the script had not opened the conversation screen. In the third, the first press on Apply came about 150 ms after the dialog opened and was ignored: `AlertComp.svelte` ignores answers in the first moments on purpose (`ANSWER_GUARD_MS`). Repeated presses were answered between 400 and 500 ms.

## Not covered
- A production build, a Tauri or Android page, a phone.
- The pause of a first take on a large profile (plan R9).
