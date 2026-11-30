# Device run DQ-R13 findings (2026-12-01)

Note 9 rows for #706 stage f (PR #1117), #708 SC-7 (PR #1110) and #1112/#1113 (PR #1116), plus the DQ-R12 D1 carry-over (active preset index after deleting a non-active preset in Studio). One Note 9 (SM-N960N, phone 2), one NORMAL build, five runner dispatches, judged here by the device session against the PR bodies. `Refs` only; lane A decides closure. Agents/** is not CI-covered, so this PR runs no CI.

Evidence is in `%TEMP%\risu-dq13\` (result files `DQ-R13-run1-result.md` to `-run5-`, folders `run1`..`run5` with CDP frames, guard frames, `adb-commands.log` and raw JSON; build and install in `apk\` and `install\`; briefs `brief-run*-full.md`). Nothing there is committed. The device session read all five result files in full; it did not repeat any row on the phone and viewed no frame itself. Everything below is the runners' observation, judged against the PR text.

## Build, device, lease

- Source `origin/main` `ce62986d2c6f3660a8fb4e26a065e46c09e7b09c` (contains #1117 stage f, #1110 SC-7, #1116). NORMAL release build in the detached worktree `.claude/worktrees/dq-r13-build` (generated Android files copied in, `node_modules` junction; lane A removes it). `result.json`: verdict pass, `commit.head` equal to that, `dirty=false`. `git status` listed `AndroidManifest.xml` and `gradlew` modified; `git diff --ignore-cr-at-eol --stat` was empty (line endings only). Unsigned sha256 `FAA09AE482E619882A42AB101F508867D515283B2338B911190469059BAFC6CB`; test-key signed sha256 `E3976E04655D5B8C2E4E083B865A8F516BB51AD5D92812C606849284B01E649E`; test certificate `69c387cd7c3fbc161f5551228da6049d91ef044e347c972e1a84a38b69a29aaf`. `sign-install.ps1` installed it over the existing install (data kept).
- Device `base.apk` read back through the guard (`apk-readback`) at the end of each run as the signed sha.
- Leases: `android-build` `dq-r13-build` (released by this session after the hash was recorded); phone leases `dq-r13-phone2`, `-phone2b`, `-phone2c`, `-phone2d`, `-phone2e` (runs 1 to 5), each granted phone 2 directly. The helper `end` released each phone lease and `lease-status` read `needsReset: false` afterwards; no runner called `lease-release`.
- Phone: SM-N960N serial `2ac80128013f7ece`, Chrome/156 WebView, viewport 411 x 773 CSS px (dpr 2.625). Fold 7 and Tab S9 not touched. `net-status` read `wifi_enabled=off associated=no validated=no` at the start and end of every run and once more after run 5 (this session). `reverse --list` and `forward --list` empty at the end of every run.
- Run routes: `sonnet-coder` with the written ruling that the `device-runner` role routes to haiku (fails) and the dispatch is registered on the sonnet-coder device route, as DQ-R12 did. Dispatches `dq-r13-build`, `dq-r13-run1` to `-run5`, all finished `completed`.
- Fixtures: the profile already held working model fields (maintainer ruling #1097); every run recorded `aiModel`/`subModel` of all presets and none was empty or unknown. The three parameter files for A4 were synthetic and created on the PC (hashes in the run 2 result).

## Deviations (stated plainly)

1. The brief asked for one emulated 360 pass "if cheap"; it ran for the C2 sheet only (CDP `setDeviceMetricsOverride` 360 x 740, cleared afterwards). Everything else is the real 411 px width.
2. Run 1's brief had no F2 (null) import, so A5 ran in run 2.
3. Run 2: the classic export leg and the Studio export content comparison are NOT RUN. Studio's Export opened the native Android save picker (`showSaveFilePicker`), which the guard cannot drive. The runner pressed Back three times instead of once (the picker goes up one folder per press) and its screenshots `s06`/`s07` incidentally captured the picker's folder lists. This session did not view them; they stay uncommitted. Later briefs said: Back once, no folder descriptions.
4. Run 2: a runner helper tap landed on the Translator temperature slider (null to 88); reverted by Undo, final state equal to the start (recorded in the result).
5. The F1 fixture's `temperature` was written as 0.65 (display scale); the app stores temperature times 100 (the main value is 80). The import stored 0.65 verbatim and the row shows 0.01. This is a fixture error of the brief, not an app defect (see A4).
6. The brief for A7 used the wrong precondition twice (see A7); run 5 repeated it on a preset with no stored `taskModes`.
7. Rows B (Set description) was named "Set character description" under category Data; the brief used the PR's wording.

## Judgement per row

### #706 stage f (PR #1117, "Device rows" 1 to 7)

| Row | Verdict | Evidence |
|---|---|---|
| 1 Memory to Own copies values; Undo restores Same; survives restart | PASS | Active `R10 plain`: Own on "Long Term Memory" wrote `taskModes` and `seperateParametersEnabled` true, the memory block got 11 keys with temperature 80 and top_p 1 (equal to main). History > Undo returned Same, empty block, flag false; Redo returned Own. After `force-stop` and relaunch (new pid) the db and the Studio control both showed Own with the same values. |
| 2 Inactive preset Emotion to Own, switch to it, shows in classic | PASS | `R10 NAI` (inactive): Emotion Own copied temperature 80, top_p 1. After "Use in chats", classic Settings > Chat Bot > Parameters > Separate Parameters showed "Emotion images" Own with Temperature On 0.80 and Top P On 1.00 and the others Off, the other three tasks Same. |
| 3 separateParameters lock row and note; inactive edit not applied on switch | PASS | The lock row `Separate parameters` shows with its own checkbox; unchecked it has no note, checked it reads "Locked: switching presets keeps this value, and edits here change it."; classic carries the group note "A locked group keeps its current value when you switch presets. Each preset keeps its own stored value." On inactive `R10 NAI bare`, Translator to Own and temperature 0 stayed out of the app-wide values on switch (toast "Kept current values: Separate parameters"; app-wide translate block stayed empty). Observation, not a fail: after switching away again with the lock off, `R10 NAI bare`'s stored Translator Own and temperature 0 were gone (overwritten by the app-wide values on the way out), which follows from "locked keeps current value" but means a locked switch discards the target's own edit. |
| 4 Import a classic-exported file into Translate/Own | PASS (export leg LIMIT) | `dq13-translate-classic.json` (keys in a different order than the rows): the db block took the 7 file keys with the file's values verbatim (0.65, 0.9, 40, 0.2, 0.1, 2, 1); the rows showed them (Reasoning effort High, Top P 0.90, Top K 40 and so on; the temperature row reads 0.01 only because my fixture used 0.65 instead of the stored scale 65); `outputImageModal` was NOT written (not in the block, top level false); mode and flag unchanged. Undo returned the exact 11-key pre-import block. The bad file (`notAKey`) was refused whole ("This file isn't a set of parameters"), block unchanged. Re-export "same values" NOT RUN: Export opened the native save picker (see deviation 3), so no file content could be compared. |
| 5 null temperature shows On at 0; null top_p Off | PASS | Import of `{"temperature":null,"top_p":null,"top_k":20}`: db temperature null, top_p null, top_k 20; Temperature row On at 0.00, Top P row Off. |
| 6 Provider group has no classic-editor button; Settings note shows | PASS | Section Model lists its buttons (model buttons, Refresh model data, "Manage in Connections") and none opens the classic editor; the paragraph "The app-wide fallback, middle-out and Ooba Mode switches and the key are in Settings." shows in it. Note: a page-level "Open in the classic editor" button still exists below the sections and in the Manage presets dialog (outside the provider group). |
| 7 Revert across a mode step after a classic toggle shows the mode-skipped note | NOT REPRODUCED (LIMIT) | Three attempts on two presets never showed `A step that changed the task parameter modes was left as it is, because a mode changed since.`. Run 2: Studio Emotion Own, classic Same then Own (ended identical), Undo applied cleanly, no note. Run 4: Studio Others Own then Same, "Revert to here" on the older step gave no note and Others stayed Own; after a classic Same, "Revert to here" on the oldest step again gave no note (Others Own). Run 5, on `R10 NovelList` whose `taskModes` was absent at the start: Studio Emotion Own, classic Same, then Undo gave "The value has changed since, so nothing was changed." (the generic precondition refusal) and no note; the history held one step, so "Revert to here" was never offered. History survived leaving and reopening Studio in all runs. The row as the PR words it is not demonstrated on the phone; a unit or PC row that drives a multi-step revert across a classic-written mode change would settle it. |

Side observations on stage f (not rows): the `overrides` group shows with eight Off rows on a preset whose `overrides` is `{}`; Frequency and Presence rows show 70.00 where the main value shows 0.70 (stored times 100; not compared with classic's own number on the phone); "Not used by this version yet." shows on the Thinking rows.

### #708 SC-7 (PR #1110)

| Row | Verdict | Evidence |
|---|---|---|
| Split string sheet at phone width | PASS | Bottom sheet 411 x 463 at the viewport bottom, no overflow (scrollWidth equals clientWidth). Source type select (Value, Variable), Delimiter type select (Value, Variable, Regex) with text inputs, Output variable input; every control 44 px high; Cancel and Save inside the viewport. |
| Regex test sheet | PASS | 623 px high sheet, no overflow; Source, Regex, Flags (each a Value/Variable select plus input) and Output variable; help line shown; Cancel/Save inside the viewport. |
| Multiline Set description field | PASS | Named "Set character description" (Data category): one Value row with a type select, Find and Edit full screen buttons, and a TEXTAREA 80 px high, resize vertical; sheet 298 px, Cancel/Save inside the viewport. |
| Save/Undo | PASS with a note | Every sheet has Cancel and Save only; there is no Undo button in the sheet (the PR row says "Save/Undo"; the history Undo is in the page header). Save was enabled with empty fields on Set character description; it was never tapped. E1 stayed at three effects throughout. |

### #1116 (#1112 help, #1113 keyboard)

| Row | Verdict | Evidence |
|---|---|---|
| Help under Get alert select value operand | PASS | Under "Options": "Options are separated by \| (pipe) character."; the field is `role=group` with `aria-labelledby` and `aria-describedby` the paragraph. |
| Help under Calculate's expression | PASS | The full classic help text shows under the expression field (same group/describedby shape). Regex test's output variable also shows its help. |
| Quick search chat Depth with the keyboard up | PASS | Real keyboard: `innerHeight` 773 to 445 and `visualViewport.height` 773.71 to 444.95. The panel scrolled itself (scrollTop 0 to 166) so the Depth input (250 to 294), Output variable and Cancel/Save (393 to 437) are all inside the 445 px window. Back hid the keyboard; the sheet stayed open and everything returned. |
| WebView resize: window or visual viewport | RECORDED | The WebView resizes the window (`innerHeight` and `visualViewport.height` change together; `offsetTop` 0, scale 1). |
| Focus on the Value input (field above Depth) | LIMIT | Value stays visible (196 to 240); Depth, Output variable and Cancel/Save are below the 445 px window (Cancel/Save 560 to 604) and need a manual scroll; they cannot all fit with the field's top kept visible. Emulated 360 x 740 (no keyboard): everything inside, no vertical overflow. |

### D1 carry-over (active preset index after deleting a non-active preset in Studio)

Studio "Manage presets" menu, delete through the same confirm (`Do you really want to remove: New Preset`, NO/YES):

- Delete a non-active preset AFTER the active one: `botPresetsId` unchanged (0), still `R10 plain`.
- Delete a non-active preset BEFORE the active one (the active preset was moved down to index 6 with Studio's Move down): `botPresetsId` went from 6 to 5 and still names `R10 plain`.
- Moving the active preset follows it by name (`botPresetsId` 1 to 6 on six Move downs, back to 0 on five Move ups).
- Verdict: the active preset is preserved by name and the index adjusts. This differs from DQ-R12's classic observation (a classic delete of a non-active preset reset the active index from 2 to 0); that remains unexplained and unrepeated (classic was not driven this run).

## Final phone state

Phone 2: NORMAL signed build `ce62986d2`; synthetic profile with seven presets (`R10 plain` active at index 0, `R10 NAI`, `R10 NAI bare`, `R10 NovelList`, `R10 tg+nai`, two `New Preset`: the old one and one throwaway); `seperateParametersEnabled` true; lock off. Task modes left by the UI: `R10 plain` Memory Own, `R10 NAI` Emotion Own, `R10 NAI bare` Memory Own (its Translator edit lost, see row 3), `R10 NovelList` now an all-Same object (was absent). App open on Studio. The three fixtures were removed by exact name; `reverse`/`forward` empty; lease released by the helper.

## For lane A

- #706 stage f: rows 1 to 6 PASS on the phone; row 4's re-export leg and row 7 (mode-skipped note) are not demonstrated. Row 7 needs a PC or unit row (a multi-step revert across a classic-written mode change); say if you want it ordered.
- #708 SC-7 PASS (the PR row's "Undo" is not a sheet control).
- #1116 #1112 PASS; #1113 PASS for the Depth case. Value-focus keeps Cancel/Save below the keyboard (reachable by scroll).
- Candidate observations, not filed: the lock discards a switched-to preset's own edit (row 3); `overrides` group visible with empty overrides; the brief template should say "Set character description" and name the Studio export as a native save path (NOT RUN by the guard).
