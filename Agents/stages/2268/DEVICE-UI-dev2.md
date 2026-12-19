STATUS: RAN (S4, DV-4a, DV-4b executed; every other row NOT RUN)

# b1cui dev2 result (#2268 recheck), Note 9 phone 1 (29f3cde9193f7ece)

## Summary
- Pinned APK sha256 verified on host = 602E47DA...F887DB1 (matches brief). Installed by reset helper `start --apk --apk-sha256` (status ok, exit 0; evidence in reset-start-evidence.md). Then guard `shell pm clear io.github.yor42.risutanium` (exit 0), launch via `shell am start -n .../.MainActivity`, `pidof` 13980, `forward tcp:6271 localabstract:webview_devtools_remote_13980` (exit 0).
- net-status start and end: `wifi_enabled=off associated=no validated=no` (exit 0). `reverse --list` at start and end: empty (exit 0); no reverse created. `forward --remove tcp:6271` exit 0.
- Reset helper end: status ok, released, needsReset false, baseline equal, removedHelpers none. Start: ok, nothing removed/stranded.
- CSS viewport 411 wide, innerHeight 773 (visualViewport.height 773.71) without keyboard, 485 (485.33) with keyboard. scrollWidth 411 <= innerWidth 411 in every measurement (no horizontal scroll). Controls with height < 43.5 CSS px in view: none (metrics.js lists all shots).
- Method: first launch had the setup wizard (Korean); picked English radio and "Skip setup" via CDP. Preset "Untitled task preset" created via Manager "New task preset" (needed for an assistant). Assistant "Mina" created via Manager form (CDP-set name + select). Taps on app controls were CDP element.click(); the two keyboard-opening taps were real guard taps: `offset --x 0 --y 63` (exit 0), `locate-css --port 6271 --url-contains tauri.localhost --selector '[data-testid=manager-assistant-notes] textarea'` (exit 0), `tap` (exit 0). One earlier DV-4a `tap` returned exit 99 ("locate record is 6.5 s old (max 5 s); locate again"); no input sent; locate repeated and tap redone once (exit 0). Screencaps use `adbg ... --out <png> -- exec-out screencap -p` (the guard requires --out before `--`). BACK = guard `shell input keyevent KEYCODE_BACK`.
- Token not written anywhere (read into a shell variable only). Logs: adb-commands.log in this folder. Helper scripts: g.ps1, shot.ps1, kb.js, state.js, metrics.js, addnotes*.js, fill.js.

## Rows (observations only)

### S4 s4-notes-empty-off.png
Cmd: Manager (Utility > Manage presets) > Assistants > Mina created; `[data-testid=manager-memory-notes-entry]` click; switch `aria-checked`=false (default off, no notes); CDP innerText of `[data-testid=manager-assistant-notes]`; screencap exit 0.
Observed: notes pane innerText exactly: `Memory notes of "Mina"` / `Memory is off for this assistant, so these notes aren't used.` / `Add note` / `No notes`. Visible texts in screenshot: header "Assistants", tabs Presets/Assistants, the heading, the memory-off line, Add note button, "No notes". Count of "No notes": in notes pane innerText 1; in document.body.innerText 1; in notes pane textContent 1. The "memory is off" line is present. (Detail view before opening showed "Off · No notes" in the memory block, outside the notes pane; not counted in the notes view.) No horizontal scroll, no undersized controls.

### DV-4a dv4-add-keyboard.png
Cmd: Add note (CDP click); locate + real tap on the textarea (exit 0); wait 1 s; kb.js; screencap.
Observed: innerHeight 773 -> 485, visualViewport height 485.33, offsetTop 0. Textarea rect top 290.1 / bottom 432.6 (left 16.8, right 389.7): inside the visual viewport. Save rect top 441.3 / bottom 485.3 (44 px high): inside the visual viewport (its bottom equals the viewport bottom, 485.3; no margin). Scrolling pane bottom 485.3. Screenshot: Memory notes heading, Add note, Note label, textarea with caret, Save and Cancel buttons fully shown directly above the keyboard (Gboard); Save is dimmed (empty draft). First BACK with keyboard open (hardware BACK, exit 0): innerHeight back to 773 (keyboard closed); state: editor still open (draft empty); dv4a-after-back1.png.

### DV-4b dv4-edit-keyboard.png
Cmd: Cancel editor (click), 8 notes added by CDP loop (addnotes-run.js, no errors, header "8 notes"); pane scrolled to bottom (scrollHeight 1501, clientHeight 660, scrollTop 840.8; 8 `li`); Edit clicked via CDP on the last `li` (shown text "Note 1 synthetic."); dv4b-before-tap.png taken; locate + real tap on the textarea (exit 0); wait 1 s; kb.js; screencap.
Observed: innerHeight 485, visualViewport height 485.33, offsetTop 0. Textarea top 289.9 / bottom 432.4: inside. Save top 441.1 / bottom 485.1 (44 px): inside (1 px... bottom 485.1 vs viewport bottom 485.3). Pane bottom 485.3. Screenshot: row "Note 2 synthetic." with Edit/Turn off/Delete above, editor "Note" with textarea "Note 1 synthetic." and Save, Cancel visible directly above the keyboard. Focus was already on the textarea before the tap (editor opens with autofocus); the keyboard measurements above are after the real tap.
BACK (guard keyevent, exit 0) #1: keyboard closed (innerHeight 773), editor STILL OPEN with draft "Note 1 synthetic." (dv4b-after-back1.png), notes view shown. BACK #2 (exit 0): editor closed, focus on `manager-memory-note-edit`, notes view still shown, manager still open.

## NOT RUN
All other rows (S1-S3, S5-S12, DV-2, DV-2b, DV-3, DV-5, MC-13680): NOT RUN as briefed.

## Packages, resets
Census start/end per helper: baseline equal, no helpers removed, none stranded. One `pm clear io.github.yor42.risutanium` (exit 0). No uninstall.
