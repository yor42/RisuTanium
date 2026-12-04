# Findings: phone 1253 rows, the owed Note 9 rows F-1, F-2 and F-3 of #1253 (Iris lorebook folder edits, merged as #1295), NORMAL build

Date 2026-12-04. Session: phone-1253-rows (orchestrator; three `sonnet-coder` device runners d0, d1, d2, one at a time on phone 2, observations only). Refs #1253 only; the issue is closed and no closing keyword is used. No application code changed. No MC entries were needed (no maintainer decision was made; the block 7440..7449 is unused).
Raw files stay in `%TEMP%\risu-p1253\` (not committed): runner results `d0-result.md`, `d1-result.md`, `d2-result.md`, the briefs `common-phone.txt` and `rows-d0..d2.txt`, the guard log `run\adb-commands.log`, start and end census in `run\`, the fixture generator and fixture in `fix\`, the mock and its script in `mock\`, screenshots in `shots\` (prefixes `d0-` 01..20, `d1-` 01..14, `d2-` 01..09). Screenshots are not committed.

Judgement scale: PASS (the row's own clause was observed to hold), FAIL, NOT REACHABLE (with the reason), OWED (a feel or untested clause). The runners recorded observations only; every judgement is the orchestrator's. I opened `d0-16-card360-s0.png` and `d0-17-card360-s2.png` myself.

## 1. Build, device, lease

| Item | Value |
|---|---|
| Source | origin/main `2935c49f9aaa08dc12d8ad24accf201d16ae56d5` (merge of #1301; contains #1295), built in a scratch detached worktree under `%TEMP%` (`node_modules` junction, gitignored generated Android files copied in); removed after the run (junction and `libalib.so` link deleted first) |
| Build | `build-apk.ps1 -Kind release` (NORMAL, not `-Measure`): `commit.head` as above, `dirty: false`, verdict pass |
| sha256 unsigned | `85FB5F86E9C862CCB2C5828DB8D53B10B9617D35E4021CE27E31A3C6BADD98EB` |
| sha256 signed (test key `69c387cd...a29aaf`, `sign-install.ps1`; a TEST build, never the release key) | `414F9A82906D6E17FD2F7FE8F299C7941427CA4BDA4F601E4E5A375335DC7692` (`signed.apk` hash read back equal; helper `start` with the signed APK) |
| Device | phone 2, SM-N960N, serial `2ac80128013f7ece`, Android 10, viewport 411x773 CSS px, DPR 2.625; 360 px rows used a CDP metrics override (360x740, cleared and read back as 411x773) |
| Leases | `p1253-build` (android-build, released as soon as the unsigned APK hash was recorded; heavy-job slot A taken and removed); `p1253-phone` (phone 2, ports 6310-6329, background renewer) |
| Reset | helper `start` (no reset owed, install and census ok), then `pm clear io.github.yor42.risutanium` once so the run began at the first-run wizard; helper `end` with the same run folder: `needsReset false`, released clean |
| Network | `net-status` `wifi_enabled=off associated=no validated=no` at the start and end of every dispatch and after helper `end`; `reverse --list` and `forward --list` empty at the end of each dispatch |
| Thermal | 30.2 to 31.0 C throughout; no wait or stop |
| Mock | `mock-persona.mjs` (a scratch copy of phone 12's), 127.0.0.1:6250 via `adb reverse`, Custom API as the auxiliary model with the throwaway key text `P1253-throwaway`; never a real provider. Rule `PROPFOLD` answers with one `iris-propose-lorebook-edit` call of 10 changes; anything else a canned reply. Stopped by its recorded PID at the end |

## 2. Deviations (named)

1. The runners were registered as `sonnet-coder` (the policy's device role for UI-reading rows).
2. Fixture: `fix\gen.mjs` (scratch, not committed) wrote one `chara_card_v2` JSON, `P1253-Folders.json`, with a 10-row lorebook (index: name): 0 Places (folder), 1 Tavern, 2 Harbor, 3 People (folder), 4 Mara, 5 Joss, 6 Old (empty folder), 7 Archive (folder), 8 Relic, 9 Rumors (top level). It was imported with the phone 8 page-hook method (a page hook replaced `HTMLInputElement.prototype.click` for type=file so the app's own Import Character flow received one JS-made File). The imported tree equalled the list above (d0, d1, d2 each read it before changes).
3. The 10-change proposal (create folder Quests, nested Side quests, rename Places to Locations, move Tavern to People, move Mara to Locations, move whole folder Archive into Quests, delete empty folder Old, add three entries into Quests and Side quests) was first run through the repo's own `parseListArgs` and `snapshotListProposal` in a scratch vitest (a copy of the `irisListProposal.test.ts` helpers, deleted afterwards) and was accepted without refusal before it went to the device.
4. Reaching Iris and Studio needed Settings > Accessibility "New chat screen (preview)" and "Studio (preview)" turned ON (the Iris button and "Open in Studio" exist only there). Both were left ON on the phone, which was released clean (its data is synthetic).
5. Selects (personality) were set by `select.value` plus a `change` event over CDP in d2; every button was a CDP touch. Textarea text was set by the native value setter plus an `input` event. Screenshots from d1 and d2 are `Page.captureScreenshot` frames (d0 used adb screencap for some).
6. Rows ran at 411 px and 360 px as stated per row.
7. Incidents with no state effect: d0 had two CDP touches land at page (0,0) from a selector that matched a hidden zero-size "Menu" button, and ran one `shell ps -A` (output not read; the socket pid came from `pidof` instead); d1 sent one touch to the disabled Undo button. My first registration of d0 carried backslash-mangled paths from my own shell quoting; it was voided (`finish --status failed`, never dispatched) and re-registered as `p1253-d0b`.

## 3. Rows

### F-1 card readability (10-row folder card at phone width)

Observed (d0, DOM measurements plus screenshots):

- The card has the 10 rows in apply order: Create folder: Quests (To: Top level, last); Create folder: Side quests (To: Quests, last); Rename folder: Places (Name, Before: Places, After: Locations); Move: Tavern (From: Locations, 1st; To: People, last); Move: Mara (From: People, 1st; To: Locations, last); Move folder: Archive (From: Top level, 4th; To: Quests, last); Delete folder: Old (note "Apply deletes this empty folder. Studio History can undo it."); Add: Find the lamp (To: Quests, last); Add: Rat problem (To: Side quests, last); Add: Lost cat (To: Side quests, last). Identical at 360 and 411 px.
- 360 px: card width 323.0; every row `scrollWidth` = `clientWidth` = 298; every From/To line 298/298, `white-space: normal`, none wrapped (each fits one line); no element's right edge beyond 360 (largest descendant right edge 326.3); `documentElement.scrollWidth` 360 = `innerWidth` 360. After scrolling to the end (scrollTop 1148 of container scrollHeight 1753), Apply (x 28.8, y 589.3, 72.2 x 44) and Discard (x 108.9, y 589.3, 85.5 x 44) lie fully inside the 360x740 viewport.
- 411 px: card width 374.1; every row 349/349; no overflow; Apply and Discard at y 622.5, fully inside the viewport.
- Time from the Send touch to the card painted: 324.5 ms (one sample; first DOM state with the Apply button 309.1 ms; mock round trips included).
- The From line of rows 4 and 5 already uses the renamed folder name (Locations) and the position as the earlier rows of the same card leave them, as the handoff describes.
- Screenshots (opened by me): the card top at 360 px shows the title, the first rows and the Delete folder note with its red bar; the bottom shows the last rows, Apply and Discard with the soft keyboard area empty; the text is large and legible, with each From/To line on its own line.

Judgement: PASS for "From/To lines readable, Apply and Discard reachable without horizontal scrolling" on this card. OWED: the "wrapped" clause. The names here are short, so no From/To line needed to wrap and the wrapping path was not exercised; a card with long folder names (for example 80 characters) would show it. Korean wording was not judged (provisional, the maintainer's).

### F-2 Apply and Undo round trip

- Leg A, Studio open on Lorebook while Applying: NOT REACHABLE on this build. With Studio open the chat container is `display:none`, so the Iris button ("Open Iris", `data-part=chat-iris-handle`) has `offsetWidth` 0; Studio's own header and Lorebook pane have no Iris control (Back, Studio dropdown, Search, History; Lorebook settings, Show Help, Add entry, Add folder, Import, Export, row buttons, Open in the classic editor). The runner did not click the hidden button by script. The handoff's "with Studio open" wording therefore has no user route; Studio is always closed when a card is applied and is opened afterwards.
- Leg B, Studio off, run twice (rounds 1 and 2), each round Apply once and Undo all:
  - Outcome note: "Applied to P1253-Folders: Create folder: Quests, Create folder: Side quests, Rename folder: Places, Move: Tavern, Move: Mara, Move folder: Archive, Delete folder: Old, Add: Find the lamp, Add: Rat problem, Add: Lost cat"; the card shows "Applied. Undo it in Studio > History." Apply to the outcome note in the DOM: 127.0 ms (round 2, one sample; round 1 timing was not captured, observer error).
  - Studio Lorebook after Apply (new folders Quests and Side quests collapsed by default, expanded by chevron; 14 rows): Locations (Harbor, Mara); People (Joss, Tavern); Rumors (top level); Quests (Side quests (Rat problem, Lost cat), Archive (Relic), Find the lamp). Old is gone. Identical in both rounds.
  - Studio > History: exactly 10 steps, newest first: Added "Lost cat"; Added "Rat problem"; Added "Find the lamp"; Deleted folder "Old"; Moved "Archive"; Moved "Mara"; Moved "Tavern"; Renamed folder to "Locations"; Added folder "Side quests"; Added folder "Quests". The Recently deleted area held one item, "Old" with Restore.
  - Ten presses of Undo: row counts (with Quests and Side quests expanded) 13, 12, 11, 12, 12, 12, 12, 12, 11, 10; the deleted-folder item disappeared at press 4 (the Old folder returned); after press 10 Undo is disabled and Redo enabled; the steps list stays at 10 entries with "Undone" prefixed. The tree after press 10 equals the starting tree row for row (names, order, nesting, counts); nothing is left in Recently deleted. Same in both rounds.
  - Studio was re-readable after each Apply with it closed, and the History steps were there although Studio had not been open during the Apply.
- Not covered: a Studio-open Apply (see Leg A); the exact "10 steps" History count was read after closing and reopening Studio, which is how the app is used.

Judgement: PASS for Studio off (one step per row, Undo each, exact old list returns, nothing left in Recently deleted, twice). Leg A NOT REACHABLE as above; the product should decide whether Iris should be reachable from Studio, or the handoff row should be dropped (a leftover, section 5).

### F-3 plain persona shows no "Iris"

- Persona set to Plain assistant (read back `plain`); the chat's floating button read "Open assistant". Sheet header "Assistant / Model: Custom API"; speaker label "Assistant".
- The card title read "Assistant suggests changes to P1253-Folders". "iris" (case-insensitive) count in the card text: 0, before and after Apply, in the 10 row labels, From/To lines, the Delete folder note and the Apply/Discard buttons; count in the sheet's attributes: 0; the outcome note ("Applied to P1253-Folders: ...") 0.
- Studio Lorebook page text and Studio > History (labels above): "iris" count 0, no attribute hits.
- One hit remained in the sheet: the stored greeting of the earlier Iris-persona transcript, "In RisuTanium, Iris reads the open character and its current chat to help you edit it ...". The runner did not press Reset, so whether a FRESH plain transcript carries that greeting was not checked.
- Undo all 10 returned the starting list; personality was set back to Iris and read back.

Judgement: PASS for the folder rows, card title, notes and History labels. OWED: the greeting text in a transcript begun under the plain persona (a fresh transcript under plain was not made; the one hit is stored text from the Iris runs).

## 4. Defects and findings (not fixed here)

1. No Iris route while Studio is open (F-2 Leg A): the card's Apply cannot be pressed with Studio open. Product question, not a defect of #1295.
2. The hit above (the Iris greeting inside a plain-persona sheet that already held an Iris transcript) may be only a stale transcript; to separate the two causes a fresh plain transcript is needed.
3. Folders created by a card (Quests, Side quests) appear collapsed in Studio after Apply; the user must expand them to see the new entries. Observation only.

## 5. Owed rows left

- F-1 wrapping clause with long folder names (OWED, cheap: a PROPFOLD variant with 80 character names).
- F-3 fresh plain transcript greeting (OWED, one Reset and one open under Plain).
- F-2 Leg A: NOT REACHABLE; needs a maintainer ruling on whether Iris should be reachable from Studio (a product choice, not asked here: the session's brief had no such decision to make).
- Korean strings for the 12 `language.iris` keys: not judged here; owed to the maintainer.

## 6. Housekeeping

- Phone 2 released clean (end census equals the start baseline; `needsReset false`). The app on the phone still has "New chat screen (preview)" and "Studio (preview)" ON, Iris ON with personality Iris, the Custom API auxiliary model pointing at 127.0.0.1:6250 (the mock is stopped), the synthetic character P1253-Folders and its Iris transcript. A later holder meets this state and resets per the lease rules.
- Not restored: the settings above; the Iris transcript lines; Studio folder expanded state.
- Scratch worktree and `node_modules` junction removed; the shared `node_modules` was not touched. All leases released; mock stopped by PID 11948; the two renewers stopped by their stop files.
