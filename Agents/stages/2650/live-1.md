STATUS: L1-L7 PASS, L8 PASS with one refuted premise (Escape does not answer the card). No app defect found in the #2650 rows. Run on export ef45f3339.

# #2650 live check 1 (2026-12-26, workflow-dispatch irisgrants-live-1)

## Summary
| Row | Result |
|---|---|
| L1 Always allow, other conversation, second assistant | PASS |
| L2 Remove, same page and from Q during a running reply | PASS |
| L3 Loaded private character | PASS |
| L4 Read app data off and on | PASS |
| L5 Peer rename, then off, while P waits | PASS |
| L6 Off and rename in one save | PASS |
| L7 v2 permission file | PASS |
| L8 360 px, en and de, keys | PASS in touch layout; Escape does nothing (by design, unchanged by this ticket) |

- The branch HEAD moved during the run: aac75002b (ja/vi/de private-question sentence) landed after the export. The German strings observed here are those of ef45f3339; no row depended on the removed sentence. `Agents/stages/2650/g2-r1.md` is untracked in the worktree and is not mine. I changed nothing in the repository.
- No device. No pnpm. Synthetic data only (Bob, Carol, Dave as open character, Eve as private).

## Refuted premises
1. "Escape or Back answers No". REFUTED for Escape. With the five-button card up, Escape left the card open and the model got no tool result (en and de); pressing No afterwards gave the refusal. `src/ts/alertEscape.ts` has `ask: 'ignore'` and `git diff d1de8a63f ef45f3339 -- src/ts/alertEscape.ts` is empty, so this is existing behavior. Plan A10 says "Enter and Back answer as before", which holds. Consequence: correct the row's wording; no code change follows from the ticket's requirements.
2. "Buttons at least 44 px" holds only in the touch layout (`html[data-input="touch"]`). With hover input the same card measured 40 px at 360 px (first L8 attempt, desktop emulation), per `--pattern-warn-action-height: 40px` for `data-input="hover"` in `src/styles/pattern-tokens.css`. Existing design (all ask cards), not this ticket's.

## Setup and harness shims (read before weighing results)
- One Node server (6550), one Vite (6551, own cacheDir), mock (9551), one headful Chrome (9552) with the repo launcher's loopback-only proxy. P and Q are isolated browser contexts. Ports were free.
- Shim: `/api/caps` was rewritten to `scheduleRunner: true` in the browser; Utility on a Node server is refused without a paired runner (`utilityAllowedIn`).
- Replies were started through store functions (`createConversation`, `openUtilityConversation`, `sendUtility`), not the composer. The card, the manager list, the Remove buttons and the L5 switch were driven by real CDP mouse/key/touch input.
- The mock calls `app_read {kind:'character', id, part:'info'}` and logs every tool result (`live/out/mock.jsonl`). A "hold" step keeps the reply running until a release file exists.
- Network: every non-loopback request in Chrome was refused by the proxy (`live/outC/proxy-refusals.jsonl`: only Google browser-background hosts). `netguard.cjs` on server and Vite logged no refusal. Chrome was never able to reach anything outside.
- Harness faults met and fixed (not app faults): a click sent immediately after a card opens is discarded by the app's 400 ms `ANSWER_GUARD_MS`; the first L8 attempt used desktop emulation, where browser Back is not installed (`shouldInstallBrowserBack` needs a mobile UA on a Node page), so `history.back()` left the page.
- Unexplained: the first Chrome process exited by itself about 3 minutes into the first boot (no crash event found). A relaunch with a second profile ran the whole check. No row ran on the first one.

## Findings
### L1 PASS (CONFIRMED)
- Card: `Let this assistant read "Bob" for this reply?` with `NO | Stop reply | Allow for this conversation | Always allow | YES`.
- Always allow: the model got `name: Bob ... desc: BOB-SYNTHETIC-DESC`; the server file became `{"v":1,"assistants":{"<Row A>":{"<Bob>":{"at":...,"epoch":"306a31f1-..."}}}}`.
- A new conversation of Row A: no card, Bob returned. Row B: card shown; No gave `Error: that character is not in the granted scope; ask the user to open it.`
- Without the feature the second conversation would have shown the card.

### L2 PASS (CONFIRMED)
- Same page: list showed `Bob / Allowed 2026. 12. 26. / Remove`. Remove: "No characters are always allowed.", file `{"v":1,"assistants":{}}`, focus on the section heading; next reply asked again and No was refused.
- Two entries: removing Bob left Carol with focus on `Remove: Carol`; removing Carol put focus on the heading.
- From Q while P's reply ran: P's first read came with no card (remembered); Q removed Bob (file emptied); after release P showed the card before its second read (result count stayed 1 while the card was up); No gave the refusal. Without a fresh read P would have returned Bob silently.

### L3 PASS (CONFIRMED)
- Eve loaded (`license: 'private'`, not a stub): card `NO | Stop reply | Allow for this conversation | YES`, then the private card; no permission written.
- Extra, Eve not loaded (stub after reload): Always allow IS offered; the private card follows; the next reply skips the first card and asks the private question again. This matches A3.

### L4 PASS (CONFIRMED)
Bob and Carol listed, two entries in the file. Switch off: section gone, file `assistants:{}`. Switch on: "No characters are always allowed." Next reply asked for Bob.

### L5 PASS (CONFIRMED)
- P: "Allow for this conversation" for Bob, first read done, reply held. Q renamed that conversation (store write of the record's `title`; I found no UI rename path and did not search beyond the store), then switched Read app data off with the UI switch. Q made 2 commit writes.
- Proof that P was waiting, taken just before release: server commit key differed from P's acknowledged key (P's was still the pre-rename one), P's title still `l5`, P's own assistant record still `readsAppData: true`, and the line "Another tab changed what this tab shows" appeared. At the same time `readsEndedByPeer` was true and the conversation permission count was 0.
- P's second read: `Error: app data is not available in this run.`, before the reply ended.
- Negative control (same steps, rename only): P waited the same way and the second read RETURNED Bob. So the refusal comes from the off.

### L6 PASS (CONFIRMED)
Rename and `setAssistantReadsAppData(false)` in one JS turn on Q (store functions, not the UI switch); exactly one `store2-commit` write was observed from Q. Same proof of waiting as L5; second read refused.

After L5, L6 and the control, P parked after the reply with the conflict dialog "Conversation: <name>: Keep mine / Keep theirs / Keep both", because both pages had changed that conversation. Expected for a two-sided change; I did not answer it and reloaded.

### L7 PASS (CONFIRMED)
File replaced with a `"v":2` file holding an entry for Row A, Bob and the CURRENT epoch. Card had no "Always allow" (so the entry was not honoured); Yes returned Bob; list showed "Couldn't load this list. While it can't be read, the permissions in it aren't used." SHA-256 equal before, after the reply and after opening settings. Original bytes restored.

### L8 PASS except as under Refuted premises (CONFIRMED, emulated phone: Android UA, touch, coarse pointer, 360x740, not a device)
- en: all five buttons 44 px; de: 44 px, "Für diese Unterhaltung erlauben" and its row neighbour 56.6 px. All inside the viewport, no element overflow, no horizontal page scroll.
- Enter (focus on the card) returned Bob (Yes). Back (`history.back()` after a touch, history state `risuBack:4`) gave the refusal and stayed on the app. Escape: ignored.
- List in en and de with a long name: rows wrap, Remove buttons 44 px high, nothing clipped.
- Screenshots: `live/out/l8-en-dialog.png`, `l8-en-list.png`, `l8-de-dialog.png`, `l8-de-list.png`. In the dialog shots the bottom sheet's focus ring is partly off the left and right edges (cosmetic).

## Blast radius
Not applicable (no change proposed).

## Load-bearing risks / limits
- Not exercised: a real Android device or WebView, the Tauri files store, a delete suggestion (R6), save failure (A5), the Iris toggle and assistant delete (A4 parts), `.bin`/`.rtb` clears (A7), a peer off arriving during an already started wait as a separate second save (L5 rename-first then off covers it, in that order only).

## Uncertain
- In the control run the waiting line was already up a few seconds after the rename, although `D1_STATUS_AFTER_MS` is 30 s; in L5 it was not. I did not trace it (not a #2650 row). Observation that would settle it: log `deferredSince.d1` on P when the deferral starts.

## Cleanup
Stopped by id: server 11536, Vite 11748, mock 12404, Chrome 31024 with its children, launcher 9356. Ports 6550, 6551, 9551, 9552 have no listener. CIM still listed pid 31024 as chrome.exe after `Stop-Process` reported no such process (a dead entry). `node_modules` untouched.

## Scratch files
All under `C:/Users/yoonc/AppData/Local/Temp/risu-b715/irisgrants/live/`: `start.sh vite.mjs cdp.mjs lib.mjs mock.mjs boot.mjs reload.mjs netguard.cjs l1.mjs l2a.mjs l2b.mjs l3.mjs l3c.mjs l34.mjs l5.mjs l7.mjs l8.mjs peek.mjs p2.mjs eve.mjs look.mjs`, folders `srv prof prof2 outC out vitecache`.
