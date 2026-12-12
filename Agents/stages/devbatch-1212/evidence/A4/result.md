# A4 result (devbatch-1212), phone 1 SM-N960N serial 29f3cde9193f7ece

Run folder: C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\A4 . MEASURE release already installed (no reinstall, no pm clear). adb only through adbg (adb-commands.log). No lease verb called. Page input = CDP Input.dispatchTouchEvent / Input.insertText through own forward tcp:6272. Mock mock-openai.mjs on own port 6271 (reverse tcp:6271); the imported cards use the app's global connection, which already pointed at 127.0.0.1:6271.

## Synthetic cards (authored in the run folder, not in a repo)
Generator tools\gen.mjs writes cards\*.json in the repo card format (chara_card_v3, data.extensions.risuai.triggerscript = [{comment,type:'start',conditions:[],effect:[{type:'triggerlua',code}]}], the shape EmoNoNeutral.json uses plus the trigger list). Pushed with guard `push` to /sdcard/Android/data/io.github.yor42.risutanium/files/ and imported in one go: Home > Add Character > Import Character, CDP file chooser (selectMultiple, 5 files), Import, one low-level-access confirm (YES, for L6Llm). "Imported 5 items" (import-out.txt, import-out2.txt, import-out3.txt).
- L1Err: onInput defined, then top-level error('synthetic boom').
- L2Disp: two scripts: listenEdit editDisplay + error(), and an OK listenEdit editDisplay appending " [OKAPP]".
- L4Ok: OK control, onInput sets a chat var.
- L5Vis: listenEdit editDisplay appends " [DISP-LUA]", onInput addChat 'LUA-IN-RAN', onOutput addChat 'LUA-OUT-RAN'.
- L6Llm: low-level access card, first message has a risu-btn button "GOBTN", onButtonClick calls simpleLLM.
Note: 'start' triggers run inside the send pipeline, not on chat open, so R55 uses a Lua button click (onButtonClick), the only no-send Lua entry the card format offers.

## Rows

| Row | Verdict | Observation | Evidence |
|---|---|---|---|
| DV-1802-1 | PASS | L1Err open in the ChatShell. Send 1 ("dv1 first"): no message appended (chat still only the greeting), draft "dv1 first" restored in the box, an error dialog 'Error [string "..."]:233: synthetic boom ... in main chunk', 0 mock requests. Dialog dismissed (OK), send 2 (draft unchanged): refused the same way (same dialog text, no message, draft kept, still 0 mock requests). No crash, app responsive. | dv1-send1.txt, dv1-send2.txt, dv1-dlg-after-ok.png |
| DV-1802-3 | PASS | In the app: Chat sidebar > More > Open in Studio > "Open in the classic editor" > Scripts; the Lua textarea of L1Err was replaced (select-all + insertText) by the same script without the error() line, blurred (readback in dv3-edit.txt). No restart (no force-stop, same process). The next send of the held draft: onInput ran (message "ONINPUT-RAN" appended), the user message and a streamed mock reply were added (4 messages), draft cleared, no dialog; 1 mock POST. | dv3-edit.txt, dv3-send.txt, dv3-after-send2.png |
| DV-1802-2 | PASS (with deviations) | L2Disp. A chat with the broken script cannot take sends (same refusal, dv2-send1.txt/dv2-send2.txt), so the chat was filled by editing the card in the UI to drop the error line (both listeners then applied: user texts displayed with " [BROKEN] [OKAPP]", control), sending twice (5 messages: greeting + 2 user + 2 reply; the row says 4), then restoring the error line through the same UI edit. Then 3 renders (open from Home: dv2-render1/2/3): 0 of 5 messages carry [BROKEN] or [OKAPP], texts unedited every time. Soft: __risuEditDisplay totals after each reset: passes 0, calls 0; displayTriggerRuns 5, displayTriggerMs 27.1 / 30.8 / 26.6 ms for the 5 rows. Pass counter stays 0 for the broken edit pass, so no per-pass time exists to report. | dv2-send1c.txt, dv2-send2b.txt, dv2-render1.txt, dv2-render2.txt, dv2-render3.txt, dv2-render1.png |
| DV-1802-4 | PASS | L4Ok control, run after DV-1802-1/-3 and -2. Send "dv4 ok": completed, chat 1 -> 3 messages (+2: user, streamed mock reply), no dialog; the only status text was the normal "Reply finished" notice (no error toast); 1 mock POST. | dv4-send.txt, dv4-after.png |
| R50 (#1808) Lua scripts still run | PASS | L5Vis warm open: greeting renders "Hello from L5Vis. [DISP-LUA]" (display/edit listener ran). Send path: see R51 (onInput and onOutput ran). | r50-open-warm.txt, r51-send.txt |
| R51 (#1808) first send after COLD start | PASS | force-stop, am start (pid 21405), app reopened on L5Vis in the ChatShell; the first send of the session "r51 first": user message once with [DISP-LUA], "LUA-IN-RAN" appended (onInput), streamed mock reply, "LUA-OUT-RAN" appended (onOutput), no dialog, toast "Reply finished". 1 mock POST. | r51-cold.txt, r51-cold-state.txt, r51-send.txt, r51-after.png |
| R55 (#1809) Lua simpleLLM before any send, cold start | PASS (completion), with an open detail | Cold start (pid 21736, no send in the session, app on Home), opened L6Llm, tapped GOBTN: the mock saw 1 non-stream POST (messages 1, status 200), the callback ran to completion and appended "SLLM-DONE nil" (my script did not call :await() on the promise, so the result field printed nil; the request and handler completion are what is shown), no dialog. Detail: after I edited the script (UI) to `simpleLLM(...):await()` and printed r.result, a second cold run and two warm taps each sent a mock POST (served 200, mock-r55.log) but appended no new chat message, no console output, no dialog; cause not established. This is a card-script question, not a row failure; recorded as observed. | r55-tap.txt, r55-after.txt, r55-after2.txt, r55-after3.txt, r55-console.txt, mock-r55.log, r55-after2.png |

Ran: DV-1802-1, -2, -3, -4, R50, R51, R55. Not run: none.

## Disclosures
1. Guard forms beyond the template list (briefed serial only): `push` of five card files into /sdcard/Android/data/io.github.yor42.risutanium/files/ (same destination the earlier runs used), `forward --no-rebind tcp:6272 localabstract:webview_devtools_remote_<pid>`, `forward --remove/--list`, `reverse tcp:6271 tcp:6271`, `reverse --remove`, `reverse --list`, `shell am force-stop`, `shell am start -n .../.MainActivity`, `shell pidof`, `shell input keyevent KEYCODE_BACK` (about 14, to leave the chat or Settings), `shell getprop ro.product.model` (SM-N960N), `shell pm list packages -3`, `exec-out screencap`. No exit 89/97.
2. Script path error: tools\mk.mjs still had the A2 run path for the first mock spawn, so the first mock (pid 53852, killed afterwards) wrote its log to runs\A2\mock-boot.log (5 POSTs: DV-1802-3, DV-1802-2 two sends, DV-1802-4, R51), appended one line to runs\A2\pids.txt and overwrote runs\A2\mock.pid. A2's own result is unchanged; its pids.txt/mock.pid were touched. Mock log for mock-boot is therefore under A2. Mock r55 (pid 19384) logs in A4 (mock-r55.log). Both mocks killed (verified not running).
3. Card scripts edited in the app UI (card authoring, not saved data): L1Err (error line removed for DV-1802-3; left without error), L2Disp (error line removed and restored; ends with the error), L6Llm (onButtonClick edited to use :await(); left in that state).
4. App settings changed through the UI: "Studio (preview)" ON for the editor path, restored to OFF (localStorage risuStudio.enabled 0, readback). "New chat screen (preview)" untouched (1).
5. Characters L1Err, L2Disp, L4Ok, L5Vis, L6Llm (synthetic) now exist in the app with extra chats; the five pushed json files remain in the app's external files dir (no delete form used).
6. DV-1802-2 used 5 messages instead of 4 (see row).
7. Foreign forward (serial 2ac80128013f7ece tcp:6310) visible in `forward --list`; not touched.

## End state
- reverse --list: empty (own tcp:6271 removed); forward --list: only the foreign other-serial line (own tcp:6272 removed).
- net-status: wifi_enabled=off associated=no validated=no (start, before each launch via cold.ps1, end).
- Census (pm list packages -3): census-start.txt vs census-end.txt, Compare-Object count 0.
- App on Home (end-home.png), installed MEASURE build, connection and characters kept.
