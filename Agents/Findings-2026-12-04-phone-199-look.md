# #199 stage 2 visual check on a Note 9 (2026-12-04)

Refs #199 (closed; not reopened). Branch `claude/phone-199-look`. Tier 0, documentation only, no application code.

## Evidence identity

- Build: origin/main `fea2890a4` (PR #1314 merge), release APK, test-key signed, SHA-256 `82416DBDAC2962020467BC3107B74346A4E909ECDCC19612B4073DD98D18A6C5`; the device `base.apk` read back the same hash. Built from a `git archive` in scratch under the `android-build` lease (compile pass, 367 s).
- Device: Note 9 phone 2 (`2ac80128013f7ece`), Android 10, 1080x2220, WebView 411 CSS px at density 420 (dpr 2.625). Phone 1 was not leased (phone 2 was granted first, after batch E released it). Wi-Fi off at start and end (`net-status`); no reverse was created; CDP forward 6310 only, removed.
- Data: synthetic only. One character "Aster Synth" created in the app; card files `aster-synth-v2.json` (version 2; 3 greetings, 3 lore entries) and `aster-synth-v1.json` (version 1) generated on the host (scratch `%TEMP%\risu-b715\p199-run\fixtures`). End: both files removed, `pm clear` run, end census equal to baseline, lease released clean.
- Runs: four registered Sonnet device-runner dispatches (`p199-r1` to `p199-r4`); raw reports and screenshots in scratch `%TEMP%\risu-b715\p199-run\r1..r4\result.md` and PNGs (not in the repository). The orchestrator read the screenshots cited below.
- File picking: the guard's `file-chooser` verb failed (exit 7, `NotReadableError`: the page cannot read `/sdcard/Download/...`; the app's external files folder does not exist, `mkdir` fails). The maintainer ruled the route in this run: the maintainer tapped the real system picker by hand (four picks: v2, v2, v2, v1). The runners never operated the picker.

## Rows

| Row | Result | Observation (source) |
|---|---|---|
| V1 hold menu shows "Update from file" | PASS with a note | Grid view hold menu entries in order: "Update from file", "Group into new folder", "Move to trash", "Cancel" (r1 `v1-menu.png`, read). The first hold only enters selection mode; the menu opens on the second hold. The menu exists only in Grid view; holds in Simple view and on the Continue card opened nothing. No "Open in Studio" entry is in this menu (that entry is not part of it in this build). |
| V2 chooser opens, a picked card opens the sheet | PASS (real picker) | The real system picker (Download, documentsui) was visible (r2 `picker-open-1.png`, read) and the maintainer's pick opened "Update from card file" (r2 `v3-411-top0.png`, read): names side by side, "Version: no version to 2", greetings warning, 11 section rows with counts (Description 3, Greetings 2, Examples 1, Creator 5, Lorebook 1 plus "May contain your additions."), four rows disabled with "This card has no app-specific settings." |
| V3 sheet at 411 and 360 px | PASS on measures, two notes | 411: document 411/411, dialog 381/381, 0 elements beyond the viewport; 360 (`wm density 480`): document 360/360, dialog 329/329, 0 overflow; the sheet stayed open on the resize (r2). Cancel and Update fully in view at the end of the scroll (r2 `v3-360-bottom.png`, read). Real taps toggled Greetings and Lorebook off and on and the Update state stayed enabled with other sections ticked. Density restored to 420. |
| V3 TalkBack | NOT RUN as TalkBack; UI dump only | With TalkBack off, `uiautomator dump` shows 8 nodes (WebView and layout views) with empty text and content-desc: no control is exposed to the dump, so per-control label presence cannot be shown from it. DOM-side each checkbox sits in a label whose text is the section title plus count; buttons are "Cancel" and "Update". Not evidence about real TalkBack reading. |
| V4 Apply updates in place | PASS | Update applied 5 sections; toast "Updated Aster Synth: 5 sections. The old version is also in Trash."; the character then showed the version-2 description, first message and 3 lorebook entries (r3). Trash then listed one "Aster Synth" snapshot. |
| V4 Restore toast restores | PASS (button is labelled "Undo") | Run 4 applied a version-1 card over version 2 (sheet: "Greetings 2 changes, Will remove 2 items", "Lorebook 1 change, Will remove 2 items"), then triggered the toast's Undo by a scripted CDP mouse event about 1 s after the tap (not a finger); follow-up text "The update was undone. The old version is also still in Trash."; description, first message and lorebook (3 entries) were back to version 2 (r4). Trash then listed two "Aster Synth" snapshots. |
| V5 Cancel changes nothing | PASS | Cancel closed the sheet with no toast; the character still held "Old description, version zero." and "Hello from the old version." (r2 `v5-unchanged.png`). |

## Defects and observations (for the maintainer; nothing was fixed)

1. **Undo toast is short and needs a fast hand (usability, MC-7354 duration).** The toast with "Undo" was visible about 6.3 to 6.8 s (r3, 450 ms polling). A runner using a located real tap missed it (the first Update tap needed a relocate). A person reading a five-section message and the button may have little time. The button text is "Undo", not "Restore" (the ticket and brief say "Restore toast"; the label comes from the shared toast host, not from the `cardUpdate` strings, which say "undone").
2. **The Undo toast stays on screen with an X after Undo.** After the scripted Undo, the "undone" text stayed visible for at least a minute in later screenshots (r4 `v4b-chat.png`, `v4b-menu.png`), with the Undo button gone. Observation only.
3. **The sheet opens scrolled to its end.** At 411 px the dialog's `scrollTop` was already 459 (the maximum) on open, so the first screen shows the lower rows, not the title or the greeting warning (r2; `v3-411-top.png` vs `v3-411-top0.png`). Repro: hold a card, pick a card with changes, read the dialog's scroll position. A likely cause is focus moving to the Update button; not investigated.
4. **Cancel and Update are not pinned.** They are the last content of the scrolling dialog, so on a 773 px high viewport the user scrolls through all 11 rows (dialog scrollHeight 1208 at 411, 1249 at 360) before either is reachable (r2). Both are reachable.
5. **Checkboxes are 16x16 CSS px** (about 42 device px); the section label wraps them, but only the input itself was tapped in the test. Whether the whole label row is a touch target was not tested by finger.
6. **A second Update with identical content is a no-op sheet.** After an update, picking the same file shows "Version: 2 to 2", every row "No change", all boxes off, Update disabled (r3). Works as designed; recorded because the sheet has no hint why nothing can be applied.
7. **Trash snapshot labels.** The first snapshot (a character that held the description "Old description, version zero.") is listed as "No description / 30 days left"; the second shows the creator note as its description line (r4). The Trash page text says "kept 30 days", while the Stage 2 handoff names a 3-day upstream purge as a known limitation; the Trash page text was not checked against that. Observation only.
8. **Failure sheet wording (harness fault, not the flow).** When the file could not be read, the sheet "Couldn't import aster-synth-v2.json" showed "Your data wasn't changed The requested file could not be read, ..." with no sentence break between the two parts (r1 `v2-sheet.png`, read). The handoff already lists the failure headline saying "import" as a known limitation.
9. **Stray input incident (r1, own app).** After a failed locate during the onboarding setup, a guard-allowed `input text` went into the Description field of the new character; the runner corrected it with DEL and verified. Not a flow defect.

## Not covered

- The native picker was tapped by the maintainer, so picker timing and behaviour on a fresh grant by `file-chooser` are not evidence; the real-finger Undo was not exercised (scripted CDP mouse event).
- 360 px was produced by density 480 on the same screen, not by a narrower device.
- Long Korean strings, TalkBack reading, a card with an image (the Pictures row was disabled in these cards) and a card with regex or triggers were not tested.
- Phone 1 was not used.
