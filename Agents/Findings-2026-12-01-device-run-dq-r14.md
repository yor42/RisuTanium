# Device run DQ-R14 findings (2026-12-01)

Note 9 rows for #708 SC-8 (PR #1119), #708 SC-9 (PR #1120), #706 row 7 (PR #1124's sequence) and the #706 row 4 re-export leg (PR #1117). One Note 9 (SM-N960N, phone 2), one NORMAL build, two runner dispatches, judged here by the device session against the PR bodies. `Refs` only; lane A decides closure. Agents/** is not CI-covered, so this PR runs no CI.

Evidence is in `%TEMP%\risu-dq14\` (`DQ-R14-run1-result.md`, `DQ-R14-run2-result.md`, folders `run1`, `run2` with CDP frames, guard frames, `adb-commands.log`, raw JSON; `apk\`, `install\`; briefs `brief-run*-full.md`). Nothing there is committed. The device session read both result files in full; it did not repeat any row and viewed no frame itself. Everything below is the runners' observation, judged against the PR text. The picker frames `d-save1/2.png` show a user folder list and stay uncommitted and unviewed.

## Build, device, lease

- Source `origin/main` `5cc8f54fe4603c2ed70a71ed058ccab5adc4d610` (contains #1119 SC-8, #1120 SC-9, #1124). NORMAL release build in the detached worktree `.claude/worktrees/dq-r14-build` (gitignored generated Android files copied in, no source copied, `node_modules` junction; lane A removes it). `result.json`: verdict pass, `commit.head` equal to that, `dirty=false`. `git status` listed `AndroidManifest.xml` and `gradlew` modified; `git diff --ignore-cr-at-eol --stat` was empty (line endings only). Unsigned sha256 `4D0234AFCFE09D3001DF39AA65C91E5792D1B43AFAF4BEC148A44429BFE28C2A`; test-key signed sha256 `C4E89B9EBAFF8993EFC18DFE96A3E8E40E35A68A1E2574B9687D4026501379A5`; test certificate `69c387cd7c3fbc161f5551228da6049d91ef044e347c972e1a84a38b69a29aaf`. A heavy-job slot was taken only after the build had started (it was released after the build).
- Device `base.apk` read back through the guard (`apk-readback`) at the start and end of each run: the signed sha.
- Leases: `android-build` `dq-r14-build` (released after the hash was recorded); phone leases `dq-r14-phone2` (run 1) and `dq-r14-phone2b` (run 2). The helper `end` released each; this session released run 2's again (idempotent). `lease-status` reads `needsReset: false`.
- Phone: SM-N960N serial `2ac80128013f7ece`, Chrome/156 WebView, viewport 411 x 773 CSS px (dpr 2.625). Fold 7 and Tab S9 not touched. `net-status` read `wifi_enabled=off associated=no validated=no` at the start and end of both runs; `reverse --list` and `forward --list` empty at the end.
- Routes: `sonnet-coder` with the written ruling that the `device-runner` role routes to haiku (fails) and the Sonnet move waits for records PR #1123 (open at dispatch); registered on the sonnet-coder device route as DQ-R13 did. Dispatches `dq-r14-run1`, `dq-r14-run2`, both `completed`.
- Reset: run 1 did `pm clear`, then imported the synthetic `r10-studio.bin` (sha256 `B0B0BCDF...31C5`, the DQ-R10 fixture regenerated) through Load Backup Locally with the CDP file-chooser intercept. All five presets carry working `aiModel`/`subModel` (#1097 ruling); none empty.

## Deviations (stated plainly)

1. The effect picker has no "Splice" or "SetDict": the runner used "Slice array variable" (`v2SliceArrayVar`), "Set dictionary value" (`v2SetDictVar`) and "Join array" (`v2JoinArrayVar`). The trigger E1 shows as "On chat send" in the UI (db type `start`).
2. Run 1 A2: the first Join save used a programmatic select value that is not an option; it is superseded, not deleted (the runner's artifact). Later edits used the keyboard.
3. Run 1: the effect "More actions" menu's Delete was below the viewport for rows 3 and 5, so the three test effects were removed through History Undo (7 steps). See observation O1.
4. Run 1: the done-alert text after the backup import was not captured; the page had reloaded.
5. Run 2: classic was reached through a blind CDP tap (no element check) that closed the classic Prompt template popup and landed on Settings > Chat Bot; the db was read right after and was unchanged. The 360 pass ran for the A and B sheets only (run 1).
6. Run 2: one `shell ls` of `/sdcard/Documents/risu-dq10` (a folder DQ-R10 left empty) to read the saved file name, which the picker field showed truncated; it held only the exported file. A guard screencap call with `--out` after `--` got exit 2 (no adb action) and was redone correctly.
7. Run 1: one `lease-renew` with the wrong token file was refused with no effect.

## Judgement per row

### #708 SC-8 (PR #1119, "Device rows owed")

| Row | Verdict | Evidence |
|---|---|---|
| Array and Dictionary categories: types enabled, sheet opens, fields stack without overflow | PASS (footer note) | Picker categories in order: Control, Chat, Alert, Lorebook V2, String, Data, Array, Dictionary, Others, then a Deprecated disclosure. Array lists 13 and Dictionary 9 types, all enabled. All 22 sheets opened as bottom sheets; `scrollWidth` equals `clientWidth` on every one (410/410 or 405/405 in the inner scroller); every control 44 px. Note: when a text input comes first the keyboard opens (`visualViewport.height` 773.7 to 445), and on five taller Array sheets (Get array variable, Set array variable, Add to array in index, Slice, Get index of value) Cancel/Save sit below the 445 px window until the panel is scrolled (then inside); sheets that start with a select, such as Join, keep them inside at 773.7. At 360 x 740 (Join, Slice): no overflow and Cancel/Save inside the viewport. |
| Join / Splice / SetDict edit saves operand type select and input | PASS | Join, Slice and Set dictionary value: type select (`value`/`var`) and input saved, re-opened through More actions > Edit with the same values; a second edit saved again; the db effect objects carried `varType`/`delimiterType`, `startType`/`endType`, `keyType`/`valueType` as set. |

### #708 SC-9 (PR #1120)

| Row | Verdict | Evidence |
|---|---|---|
| v2CreateLorebook, v2SetLorebookAlwaysActive, v2SystemPrompt: no overflow, Cancel/Save inside the viewport | PASS for always-active and system prompt; FAIL on the strict wording for Create lorebook | No horizontal overflow on any (Create lorebook 405/405, the others 410/410). Always active: sheet 328.7 px, checkbox row 44 px high, one real tap toggled it true to false, Cancel/Save inside. Add system prompt: location select (System start, System history end, System prompt end), Value/Variable select, textarea 80 px, Cancel/Save inside. Create lorebook: 4 fields with a multiline prompt (textarea 80 px), sheet 657.7 px high, inner scroller (700 over 656); Cancel/Save are at y 760.8 to 804.8, outside the 773.7 viewport until the panel is scrolled to its end (then 717 to 761). Same at 360 x 740 (755.8 to 799.8, inside after scroll). Reachable, but not inside the viewport as the PR row words it. Modify lorebook behaves the same. |
| v2UpdateGUI no-config text | PASS | Body text "No Config" (also Stop prompt sending); sheet 141.9 px, no controls, Cancel/Save inside. |

Lists: Lorebook V2 has 8 types and Others 7, all enabled.

### #706 row 7 (PR #1124's sequence for PR #1117 row 7)

| Row | Verdict | Evidence |
|---|---|---|
| Mode-skipped note shows after the 5-step sequence | PASS | On `R10 plain` (taskModes absent, all Same): step 1 Temperature 80 to 100 (one history entry); step 2 Memory Own (`taskModes` memory own, memory block copied from main); step 3 Temperature 100 to 150; step 4 classic Separate Parameters > Emotion images Own (emotion block copied; History showed no new entry for the classic write); step 5 "Revert to here" on the step-1 entry, once. Result: Temperature back to 100, `taskModes` unchanged (memory and emotion own), memory and emotion blocks unchanged, and the History panel showed, in red, "A step that changed the task parameter modes was left as it is, because a mode changed since." The generic "The value has changed since, so nothing was changed." did not show. The history then listed "Reverted to an earlier step" on top with Undo enabled. This confirms `Agents/Findings-2026-12-01-706-row7-mode-skipped.md` on a device, including that the sequence needs the step-3 landing step. |

### #706 row 4 re-export leg (PR #1117 row 4)

| Row | Verdict | Evidence |
|---|---|---|
| Studio Export of the imported Translate block writes the same values | PASS | Translate Own, import of the classic-shaped file (7 keys plus `outputImageModal`, temperature 65 at the stored scale): the block took the 7 keys with the file's values; `outputImageModal` not written. Export opened the native save picker; the guard screencap worked with the picker in front; ONE `adb shell input tap` on Save (MC-5572, confirmed by the maintainer in this session) saved a file with the suggested name. Content: the 7 keys, equal to the imported values (temperature 65, top_k 40, top_p 0.9, frequency_penalty 0.2, presence_penalty 0.1, reasoning_effort 2, verbosity 1), no `outputImageModal`, no extra keys. The file was removed by exact name. |

## Observations (not rows, not filed)

- O1. The effect "More actions" menu (Edit, Insert above, Paste above, Move up, Move down, Copy, Delete) is a fixed-position block about 310 px high; for lower effect rows its bottom reached y 827 on a 773 px viewport, so Delete could not be tapped and the page could not scroll further. Candidate defect for the Studio scripts form (not tied to a PR row). Possibly related to the sheet footer work on `claude/1122-sheet-footer`.
- O2. Studio shows the model of `R10 plain` as "Google Cloud Gemini Flash 3 Preview" on its Advanced page and the classic Model tab while the db `aiModel` reads `gpt4o` (DQ-R10 also noted `R10 plain` model fields changing); unexplained, not investigated.
- O3. Tapping an effect row's text does not open its sheet; Edit is in the More actions menu.

## Final phone state

Phone 2: NORMAL signed build `5cc8f54fe` over the reset profile: the five `R10` presets with `R10 plain` active; its `taskModes` memory, emotion and translate own, otherAx same; temperature 100; the Translate block holds the imported values. Studio (preview) ON. Character `Synthetic 0` with E1 at 3 effects. The fixture and the exported file were removed by exact name; `reverse`/`forward` empty; leases released.

## For lane A

- #708 SC-8: both rows PASS (footer note for the keyboard-up case).
- #708 SC-9: the Create lorebook footer is outside the viewport until the panel scrolls (a strict FAIL of the PR row; decide whether the inner scroll is acceptable or whether #1122's footer work covers it). The other rows PASS.
- #706 row 7 PASS; row 4 export leg PASS. The #706 device rows are now all demonstrated; the lane decides closure.
- O1 is a candidate ticket.
