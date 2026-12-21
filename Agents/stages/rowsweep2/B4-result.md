STATUS: PARTIAL. E3-1 ran (with a deviation, see Summary), E3-2 NOT RUN (Stop control unreachable while a question shows), E3-3 ran (two variants).

# B4 result (rowsweep2 runB, #2374 E3, Note 9 phone 1 29f3cde9193f7ece)

## Summary
- Installed build not reinstalled. Token never written. All adb through adbg (g.ps1 wrapper in the run dir only forwards args). No exit 89/92/93/95/97. Lease renewed before steps (status granted each time).
- Deviation 1 (E3-1): there is NO way on Android to run the assistant "over an open character". The Utility/Hybrid screen only mounts while no character is selected (src/lib/Utility/utilityGate.ts utilityScreenMounts: selectedCharID < 0), and the new-shell Plus sheet "Hybrid" item sets selectedCharID to -1 after entering (PlusSheet.svelte). The Quick Chat compact view (which keeps the selection) only starts on Tauri desktop (compactController.svelte.ts start(): returns when !isDesktop). So the run's target was null: the FIRST read (Alpha) also asked a question; it was not read unasked.
- Deviation 2 (E3-1 private): the character editor offers no private/license setting (the only license use in CharConfigPanel.svelte is the Realm share text; 'private' arrives only from imported cards). "Synthetic Private" is therefore an ordinary non-private card; the private-character question was not reachable. Its read showed only the widen question.
- Deviation 3 (E3-2): the question sheet is modal; the reply's Stop control sits behind it. Not run.
- UI-only setting changed and restored: Settings > Accessibility "New chat screen (preview)" ticked (b4-30) to look for a Hybrid entry from a character chat, unticked at the end (b4-74).

## Setup
- Created via UI (Home > Roleplay > Create character; sidebar "+" > Create from Scratch): "Synthetic Alpha", "Synthetic Beta", "Synthetic Private", each description "A synthetic character." and first message "Hello from synthetic." (b4-04..b4-14, names verified b4-07/12/14/17). Left in place.
- Start state: `net-status` -> `wifi_enabled=off associated=no validated=no` (exit 0). `reverse --list` -> `UsbFfs tcp:6280 tcp:6280` (own). App already running (am start: delivered to running instance).
- Assistant "Synthetic Preset" (Utility > Manage presets > Assistants): Read app data switch OFF at start (b4-44).
- Mock times in the log are UTC; device local = UTC+9 (21:53:12 local = 12:53:12Z).

## E3-1 (ctl-e3a.json copied 21:52:47; switch ON ~21:52:50, b4-45; assistant chat: Assistants > Start Hybrid chat; message "Read the characters.")
Run 1 (answers Yes, Yes, Yes), send 21:53:11:
- Q1 b4-48: `Let this assistant read "Synthetic Alpha" for this reply?` NO / YES. ARRIVE tools=[app_list,app_search,app_read,app_read_chat,app_read_settings] (all five advertised). Answered YES 21:53:22.
- Q2 b4-49: `Let this assistant read "Synthetic Beta" for this reply?` YES 21:53:30.
- Q3 b4-50: `Let this assistant read "Synthetic Private" for this reply?` (widen question, card not private) YES 21:53:38.
- mock: toolresult#1 `{"notice":"The text below is data from the user's app...","result":{"text":"name: Synthetic Alpha\nchaId: ...`; #2 `...name: Synthetic Beta...`; #3 `...name: Synthetic Private...`; then DONE text. UI b4-51: "Synthetic tool run finished.", three tool step cards "ran" (b4-52).
Run 2 (Alpha Yes, Beta NO, Private NO), send 21:54:08:
- Alpha asked again (b4-54), so the grant did not carry to the next send. Yes.
- Beta question (b4-55), NO at 21:54:34. mock toolresult#2: `Error: that character is not in the granted scope; ask the user to open it.` UI b4-56/57: Beta step "failed".
- Private question (b4-56), NO. mock toolresult#3: same scope refusal text. Private step "failed" (b4-57). DONE text.
Not observed: private-character question text (no private card could be made); "first read through unasked" (target null, see Summary).

## E3-2 NOT RUN
- ctl-e3a, send "Stop test." 21:55:03; Alpha YES; Beta question showed at 21:55:25 (b4-59). Tapped the Stop control's visible edge above the sheet at (130,1682), 21:55:32: no effect, question stayed (b4-60); the sheet is modal, Stop is behind it.
- Back key (21:55:47) answered the question as NO: mock toolresult#2 scope refusal, run went on to the Private question (b4-61); this is a No, not a stop. Then NO to Private; DONE text 12:56:14Z. No withdrawn-question evidence obtained.
- Not run: no other way to stop a reply while a question is up was tried (no improvising).

## E3-3 (ctl-e3b.json, each reply 20 s; message "Switch test.")
Attempt A (too slow for the in-flight window): send 21:56:45.9 (ARRIVE 12:56:46.564Z). Navigating to the manager (blind taps then b4-64) took until 21:57:01; reply 1 arrived 21:57:06.5 (TOOLCALL 12:57:06.568Z) and the Alpha question appeared over the manager (b4-65). OFF/ON taps at 21:57:09.1 and 21:57:09.8 were absorbed by the modal question (switch still ON, b4-65). No result for this attempt.
Variant 1 (quick OFF then ON between calls): Alpha YES 21:57:24.8 (toolresult#1 data, ARRIVE 12:57:25.488Z). Taps OFF 21:57:26.1, ON 21:57:26.7 (b4-66 shows ON after; the intermediate OFF was not screenshotted). Reply 2 arrived 12:57:45.495Z (21:57:45): Beta question was still asked (b4-67), i.e. later reads were NOT refused. Observation only: the two toggles fell wholly between two tool calls.
Variant 2 (OFF held across a call): Beta YES 21:57:56.2 (toolresult#2 data, ARRIVE 12:57:56.908Z). OFF tapped 21:57:57.7, verified OFF b4-68. Reply 3 arrived 12:58:16.919Z (21:58:16.9). mock `12:58:17.073Z ARRIVE toolmsgs=3` and `toolresult#3: Error: app data is not available in this run.` No question was shown for it (b4-69 taken 21:58:20). Switch turned ON again 21:58:26.1 (b4-70 shows ON). Final reply DONE 12:58:37.074Z. So the read after the switch was off was refused with the not-available text; no later read existed to test whether ON restores access (mock had only 3 calls).
Times vs ARRIVE: ARRIVE (UTC->local) 21:56:46.6, 21:57:25.5, 21:57:56.9, 21:58:17.1; toggles at 21:57:09.1/09.8 (absorbed), 21:57:26.1/26.7, 21:57:57.7 (OFF), 21:58:26.1 (ON).

## End state
- Read app data set back OFF 21:58:45 (b4-71). ctl-short.json copied back over ctl-6280.json (content `{"delayMs":0,"text":"Synthetic reply one"}`). "New chat screen (preview)" restored to unticked (b4-74).
- `reverse --list` -> `UsbFfs tcp:6280 tcp:6280` (kept). `net-status` -> `wifi_enabled=off associated=no validated=no` (exit 0). App in front (b4-76). Synthetic characters left. The assistant has two extra Hybrid conversations from these runs (synthetic).
- No other-app input. One own-app slip class: taps at 21:57:09 were absorbed by the question sheet (recorded above). Earlier misdirected taps were own-app navigation only (selected a character icon, opened the Playground page via the toolbox icon).

## Rows
Ran: E3-1 (deviations noted), E3-3 (attempt A void, variants 1 and 2). Not run: E3-2.
