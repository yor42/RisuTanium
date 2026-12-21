STATUS: PARTIAL. E3-1 and E3-2 ran (observations); E3-P NOT RUN (pick exit 4); R5 NOT RUN.

# Run C result (Iris E3 after PR #2561), Note 9 phone 2 (2ac80128013f7ece), pinned debug APK, mock port 6310

## Summary
- Start helper status ok. net-status start/end: wifi_enabled=off associated=no validated=no. reverse --list at start empty; own reverse tcp:6310 created and removed; list empty at end. No Wi-Fi window used.
- Setup (UI, synthetic): characters "Synthetic Alpha" and "Synthetic Beta" (Create character / sidebar +), connection Reverse proxy https://127.0.0.1:6310/v1 key x (a first "Custom endpoint" connection was also added and left unused), preset "Synthetic Preset" (model Custom API), assistant from it with Read app data ON and a persona (Hybrid refused to start an assistant without a persona until one was typed). Settings > Accessibility "New chat screen (preview)" ticked to get the plus sheet and unticked at the end (c-79).
- Mock: mock2.mjs, ctl-6310.json: app_read Alpha then app_read Beta (by name, part info). Log: mock-6310.log. Screenshots c-NN.png in the run folder (360 dp = 1080 px wide).
- Entry: Home > Synthetic Alpha > plus sheet (c-52) > Hybrid (c-53). Binding then needed picking the assistant in the "Task preset" select (c-55..c-62).

## E3-1 (ran)
- Chip: after picking the assistant the screen shows "Reading Synthetic Alpha" with an X button (c-62, c-63).
- Send #1 ("Read the characters."): mock ARRIVE 23:27:53.047Z, TOOLCALL app_read(Alpha); next ARRIVE 23:27:53.294Z already carried toolresult#1 with "name: Synthetic Alpha ..." (about 250 ms, no sheet; c-64 shows the first step "app_read ran" Alpha and the question already for Beta). So the bound Alpha read ran without a question.
- Beta question (c-64): text `Let this assistant read "Synthetic Beta" for this reply?` buttons NO, Stop reply, YES. Yes (tap 23:28:04) -> toolresult#2 "name: Synthetic Beta ..." then DONE text (c-65/c-66 both steps "ran").
- Send #3 ("Back test."): Alpha unasked again; Beta question; Back key pressed -> toolresult#2 `Error: that character is not in the granted scope; ask the user to open it.`, run continued to DONE (23:28:58.216Z); Beta step "failed" (c-71). (I did not screenshot the sheet in that run, c-69 was taken but not read; the text came from the mock.) "No" button itself was not tapped; the refusal text is from the Back key.
- Chip cleared with its X (c-72: chip gone). Send #4 ("Clear test."): Alpha now asked: `Let this assistant read "Synthetic Alpha" for this reply?` (c-73), mock had received only ARRIVE toolmsgs=0 and the TOOLCALL.

## E3-2 (ran)
- Layout at 360 dp: three buttons NO / Stop reply on one row, YES full width below; no clipping visible (c-64, c-67, c-73).
- Send #2 ("Stop test."): Alpha unasked, Beta question shown (c-67). Tapped Stop reply at (793,1857): sheet gone, Beta step shows "stopped" (c-68), nothing granted. Mock ARRIVE count 5 at question time and still 5 eight seconds later (no follow-up request, no toolresult#2 line for that run).
- Back key answers No: see Send #3 above (refusal text, run continues).
- Send #4 question was ended with Stop reply (tap 793,1857); total ARRIVE lines 9 at end, none after the last TOOLCALL.

## E3-P (NOT RUN)
- Cards pushed with fixture-push.ps1 (both verdict=pass), app import sheet opened (Characters > + > Import Character), system picker showed private-card.json and plain-card.json (c-76).
- Command: adbg.mjs pick --serial 2ac80128013f7ece --log ... --own-ports 6310,6311 --own-package io.github.yor42.risutanium --state <runC>\pick-state.json --name private-card.json --wait-s 10
  Output: `adbg: pick error: the protected-node answer of the dump is malformed; not a no-match`, exit 4. Stopped per rules. Earlier forms before it: exit 2 (usage) and one exit 97 (`-- pick`), nothing sent to the device.
- After: KEYCODE_BACK once, app in front, add-character sheet cancelled; documentsui pid 21626 oom_score_adj 900 (background); com.google.android.documentsui has no pid. Cards removed from /sdcard/Download by exact name with fixture-push -Remove.
- Private question text not observed. Plain-card no-question not observed.

## R5 (NOT RUN)
- Not started after the pick stop; needs a Wi-Fi window and scheduling.

## Disclosures
- adb input taps/swipes/text/keyevent used through the guard for navigation (guard accepted each, exit 0). No other-app input. No exit 89/92/93/95 occurred.
- App data created by this run is synthetic and left in the app (census compares packages only).
