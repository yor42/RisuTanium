STATUS: RAN (rows S1-S6, S8, S10, S11, DV-2, DV-2b, DV-4, MC-13680 executed; S7, S9, S12, DV-3, DV-5 NOT RUN as briefed)

# b1cui dev1 result (#2268 B1c screens), Note 9 phone 1 (29f3cde9193f7ece)

## Summary
- Build: pinned APK b1cui-debug-50124b1.apk, sha256 AAD8047848D156DE5C0170F1A8900840061D7F21C02369FD60191355578F147D (verified on host before install; installed by the reset helper `start --apk --apk-sha256`, guard calls `install -r` exit 0 and `apk-readback` exit 0, see reset-start-evidence.md).
- Start net-status: `wifi_enabled=off associated=no validated=no` (exit 0). End net-status: same (exit 0). `reverse --list` at start and at end: empty (exit 0), no reverse created by the run. Forward 6271 created and removed (`forward --remove tcp:6271` exit 0).
- Reset helper start: status ok, census-start 23 packages, all standing, nothing removed. End: status ok, baseline equal, released, needsReset false.
- CSS viewport 411 x 773 (dpr 2.625). In every shot `document.scrollingElement.scrollWidth` = 411 <= innerWidth 411 (no horizontal scroll). Controls in view with height < 43.5 CSS px: none in any shot (metrics.js lists them; every `small` list was empty). Sheet buttons measured 44.0; recall input 44; Show more 44.
- Method notes (deviations to be aware of): (1) taps on app controls were CDP `element.click()` via cdp.mjs (brief allows CDP UI-driving); the only real finger tap was DV-4 (guard `offset`, `locate-css`, `tap` chain, needed to raise the soft keyboard). (2) Hardware BACK was guard `shell input keyevent KEYCODE_BACK`. (3) The guard refuses `--out` after `--` (exit 2, "--out is an adbg option and goes before --"), so screencaps were sent as `adbg.mjs --serial ... --log ... --own-ports ... --own-package ... --out <png> -- exec-out screencap -p`; same adb arguments, `--out` placed where the guard requires it. (4) First app launch showed the setup wizard in Korean (device language): picked English, "Skip setup", via CDP clicks. A task preset "Untitled task preset" was created through the Manager UI (needed to create an assistant; no persona required). Assistant "Mina" created via the Manager form. (5) An early attempt to write a helper script containing the lease token was blocked by the permission classifier; nothing was written (verified by directory listing). No token appears in any file.
- Command logs: C:\Users\yor42\AppData\Local\Temp\b1cui\dev1\adb-commands.log. Helper scripts (token-free): metrics.js, state.js, shot.ps1, back.ps1, settext*.js, addnotes*.js in the same folder.

## Rows (observations only)

### S1 s1-switch-off.png
Cmd: CDP click path to Manager > Assistants > New assistant (name Mina, preset Untitled task preset) > Create assistant; scrolled `[data-testid=manager-assistant-memory]` to centre; `shot.ps1 s1-switch-off` (screencap exit 0).
Observed: detail of Mina; "Memory across chats" switch `aria-checked=false`; help text "When on, this assistant can use its notes and, if you include them, older chats."; line "Off · No notes"; link "Change for all assistants" (underlined); "Memory notes" full-width row with chevron. No horizontal scroll.

### S2 s2-legacy-sheet.png
Cmd: CDP click `[data-testid=manager-memory-switch]`.
Observed: bottom sheet "Use older chats for memory?" with 3 consequence lines and 3 buttons: Cancel, Don't include, Include older chats (each 44.0 px high). `document.activeElement` text = "Cancel". Then Cancel clicked: sheet gone, switch `aria-checked` = "false", focus returned to `manager-memory-switch`.

### S3 s3-on.png
Cmd: click switch again, click "Don't include".
Observed: switch `aria-checked=true`, no dialog; line "On · No notes · Older chats left out"; "Change for all assistants" link and "Memory notes" entry shown.

### S4 s4-notes-empty-off.png
Cmd: click switch (off; no sheet, `aria-checked=false`), click `manager-memory-notes-entry`.
Observed: heading `Memory notes of "Mina"`, "No notes", standing line "Memory is off for this assistant, so these notes aren't used.", "Add note" button, and a second "No notes" empty-state line below it (so "No notes" appears twice).

### S6 s6-editor-over.png (and s6-editor-counter.png)
Cmd: click Add note; set textarea value via native setter + `input` event to 1850 then 2050 `x` characters.
Observed: at 1850 the counter reads "1850 / 2000" (Save `aria-disabled=false`); at 2050 the counter reads "2050 / 2000", red text "Notes can be up to 2000 characters.", Save `aria-disabled=true` (`disabled` attribute false; visibly dimmed). Cancel discards (counter text had not refreshed in the immediate DOM read after Cancel; the editor was gone on the next action).

### S5 s5-paged.png (also s5-paged-before.png)
Cmd: CDP loop (addnotes*.js): Add, set "Note N synthetic.", Save, N = 1..60, no loop errors; counts read 12, 36, 60.
Observed: with 60 notes the list renders 50 `li`; button "Show more (10 left)" (44 px) at the bottom (s5-paged-before.png); after click 60 `li`, no Show more, "Delete all notes" button below (s5-paged.png). Header summary "60 notes". Each row: note text, "Written by you", Edit / Turn off / Delete.

### S8 s8-delete-all.png
Cmd: click "Delete all notes".
Observed: bottom sheet (danger styling) headline `Delete all memory notes of "Mina"?`, one line "60 notes will be deleted permanently.", buttons Cancel (focused, 44.0) and "Delete all notes" (44.0, enabled, `disabled=false`, no `aria-disabled`). No separate arming step (checkbox/confirm field) was visible before the primary button. Cancel clicked: sheet closed, 60 notes still stored (`h2` summary "60 notes", rows shown 60).

### S10 s10-profile-invalid.png
Cmd: at the list ("Memory for all assistants" section; reopened Manager > Assistants tab), set recall input to 40 with native setter, dispatch `input` and `change`, `blur()`.
Observed: red notice "Enter a whole number from 1 to 32."; input value back to "8" (effective value; "(default)" label shown, "Use default" stays disabled). Input height 44.

### S11 s11-include-sheet.png
Cmd: click `manager-memory-legacy-include` ("Included").
Observed: sheet "Include older chats?" with 2 consequence lines ("Older chats may contain text from attached files that isn't marked.", "Your answer applies to all assistants.") and 2 buttons: Cancel (focused) and "Include older chats" (both 44.0). Cancel clicked: no dialog; `aria-pressed` Included = "false", Left out = "true".

### DV-2 (hardware BACK, `shell input keyevent KEYCODE_BACK` through the guard, each exit 0; state read via state.js after each)
Start: notes view, editor open, draft "draft-x" (via native setter + input).
1. BACK 1 (dv2-back1.png): editor closed; notes view still shown; manager open; focus on `manager-memory-add`.
2. Reopen Add: editor open, textarea value "draft-x" (draft kept). 
3. BACK: editor closed again (focus `manager-memory-add`).
4. BACK (dv2-back-notes-closed.png): notes view closed, detail shown, focus on `manager-memory-notes-entry` ("Memory notes").
5. BACK (dv2-back-list.png): detail closed, list shown (manager open, Assistants tab).
6. BACK (dv2-back-manager-closed.png): manager closed, Utility home shown.
Sheet cases: with the Include sheet open at the list, BACK (dv2-sheet-back.png): sheet closed, manager still open, Included `aria-pressed=false`, Left out `true`, no notice. With the Delete-all sheet open in the notes view, BACK: sheet closed, notes view still shown, header "60 notes" (nothing deleted), focus on `manager-memory-delete-all`.

### DV-2b (header Back arrow)
Cmd: notes view, Add, draft "draft-y", click `[data-testid=manager-back]` (CDP click).
Observed (dv2b-header-back.png): editor closed first (notes view and manager still shown, focus `manager-memory-add`); reopening Add shows "draft-y".

### DV-4 (dv4-keyboard.png, dv4-keyboard2.png, dv4-keyboard-scrolled.png)
Cmd: Cancel editor, Edit on the last of the 50 visible rows ("Note 11 synthetic."), guard `offset --x 0 --y 63` (exit 0), `locate-css --selector '[data-testid=manager-assistant-notes] textarea'` (bounds [77,891][990,1265], exit 0), `tap` (exit 0). Soft keyboard (Gboard) appeared; `innerHeight` 773 -> 485.
Observed right after the tap (2 s and 4 s later): the scrolling pane (`.overflow-y-auto` div) was 372 CSS px high with bottom at 388 CSS px while the keyboard top is at 485 CSS px (blank band about 97 CSS px between pane and keyboard in the shot); textarea box top 315 / bottom 458, clipped at the pane bottom (about 73 px of it visible); Save at top 467 / bottom 511 (44 px high), outside the pane, NOT visible. Pane `scrollTop` 6776 of max 7065 (scrollHeight 7437, clientHeight 372): not auto-scrolled to put Save in view. After a manual `scrollTop += 140`: textarea 175-318, Save 326-370, both fully visible above the keyboard (dv4-keyboard-scrolled.png).

### MC-13680
Cmd: notes view, Add, draft "draft-z", click `manager-tab-presets`, then `manager-tab-assistants`.
Observed (mc13680-tab-roundtrip.png): Presets tab showed the preset list; after returning to Assistants the notes view is shown with the editor open and the textarea value "draft-z" (focus on the TEXTAREA).

## NOT RUN
S7 (500-note cap), S9 (left-out list), S12, DV-3, DV-5 (TalkBack): not run as briefed.

## Packages, resets
Census start/end: 23 third-party packages, all `standing` (incl. io.github.yor42.risutanium, io.github.yor42.tbdriver); no helpers removed, none stranded; end census equals baseline. One `pm clear io.github.yor42.risutanium` (guard exit 0) was run after the helper's install, before first launch, so the app started on an empty profile. No other resets. No `uninstall` needed.

## Open items for the PR session
- The lease was released by the reset helper's `end` (released, needsReset false), as brief section 7 prescribes; the PR session's release is idempotent.
- Screenshots in the same folder as this file.
