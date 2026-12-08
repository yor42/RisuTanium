# Raw results, device batch P2c (2026-12-08)

Verbatim runner and investigator result files (observations by subagents; not judged). Findings: [Findings-2026-12-08-dev-p2c.md](Findings-2026-12-08-dev-p2c.md). The per-send JSON, profiles and screenshots stay in scratch (`%TEMP%\risu-b715\p2c\`).

---
## d1-result.md

STATUS: SETUP COMPLETE (rows 1-7 ran; observations only)

Guard log: BASE\run\adb-commands.log. Scripts: BASE\p2c-d1\ (drivers copied from p2b-d2, p2b -> p2c). Screenshots: shots\p2c-d1-01-home, -02-menu, -03/-04-chatbot, -05-embed, p2c-d1-end.png.

## Row 1
- net-status start: wifi_enabled=off associated=no validated=no
- getprop ro.product.model: SM-N960N
- reverse --list at start: empty (no reverses).

## Row 2
- Command: workflow-device-reset.mjs start --request devp2c-note9b --token <file> --run BASE\run (the trailing "." in the dispatch text was left out: the helper's parser rejects it with "Expected --key value"; first attempt with ".", exit 1, did nothing). Second run: status ok, phase start, resetDone false, stranded [], removedHelpers [], exit 0. census BASE\run\census-start.txt, evidence BASE\run\reset-start-evidence.md.

## Row 3
- unsigned apk sha256: 41AC78BD1EBAEE235F45399ECA401E50C1B0017FBA416C392CC86163B304D208 (matches pinned).
- sign-install.ps1 (no -AllowClear) exit 0. verdict=pass reason="installed, debuggable=False". install output "Success" (incremental, streamed). test key sha256 69c387cd7c3fbc161f5551228da6049d91ef044e347c972e1a84a38b69a29aaf (created=False).
- result.json build.apkSha256 field reads 000035163CF2AAAC913BFD2E71B5924E97729602B77AE1EF3BC3105FD01F7351 (as printed; recorded verbatim, the script's own field; resigned=true). result.json: BASE\install\result.json.

## Row 4
- net-status before launch: off/no. am start MainActivity: "Starting: Intent". pidof 20144; /proc/net/unix socket webview_devtools_remote_20144; forward tcp:6311 -> prints 6311, rc 0.
- Page href http://tauri.localhost/, title RisuTanium. Profile populated (not Welcome).
- Characters (12): LC E0, LC E250 A0, LC E1000 A0, LC E3000 A0, LC E1000 A20, LC E1000 A100, LC E1000 A100 norec, LC E3000 A100, LC E1000 A0 d20, LC Long5000 mem, LC Long5000 nomem, P2B Small Lore. No Heavy Bench / Synthetic 1 icons seen in the sidebar (not required by this dispatch). Fixtures LC E3000 A0 and LC Long5000 mem present. Open chat on launch: LC E3000 A0 ("Hello.").
- localStorage risu-measure-savepass: null (not set). typeof __risuSavePassMeter = undefined (expected while the key is off), __risuChatPhases = object, __risuCommitMeter = object.
- App version text: not found in the Settings menu text (list shows categories and Terms/Privacy only); not read.
- Model (Settings > Chat Bot): model dropdown shows "Custom API"; Request Model field "mock-model"; Format OpenAI Compatible; key shown masked only (not read). Long Term Memory type select value hypaV3 (Settings > Other Bots; this is the global setting, per-character override not checked). Embedding select value "custom", model field "mock-embed". Chat Bot panel also showed "Could not download model data" after the Refresh area (observed in the screenshot; I did not press Refresh).

## Row 5
- Mock: node BASE\p2c-d1\mock-1463-lb.mjs --port 6312 --reply-bytes 2000 --chunk-bytes 4 --chunk-delay-ms 2 --log ...\mock-requests.jsonl --arrival-file ...\arrivals.jsonl; port 6312 free before (0 connections). PID 45072 (BASE\p2c-d1\pids.txt, BASE\mock.pid). /__ping -> {"ok":true,"mock":"openai"} (also again at the end). Still running.
- reverse tcp:6312 tcp:6312 -> 6312 rc 0; reverse --list: "UsbFfs tcp:6312 tcp:6312".

## Row 6 (Settings UI, CDP click + Input.insertText)
- OLD chat Model URL read: http://127.0.0.1:6271/v1/chat/completions -> NEW http://127.0.0.1:6312/v1/chat/completions.
- OLD embedding custom URL read: http://127.0.0.1:6271/v1 -> NEW http://127.0.0.1:6312/v1.
- Old values in BASE\old-endpoints.txt. Not restored.
- Read back after closing and reopening both panels: chat URL http://127.0.0.1:6312/v1/chat/completions; embedding URL http://127.0.0.1:6312/v1.
- One stray hit-tested click landed on a non-target element inside the Chat Bot panel (an elementFromPoint at the close X returned a container; click at css 205,386, around the URL label). The URL value was re-read afterwards unchanged. No other effect seen.

## Row 7
- Final state: app in front on the LC E3000 A0 chat (home), sidebar closed, no dialog, no settings open. Screenshot shots\p2c-d1-end.png.
- Left in place: CDP forward tcp:6311 -> localabstract:webview_devtools_remote_20144 (app pid 20144); reverse tcp:6312 tcp:6312; mock PID 45072 running.
- net-status at end: wifi_enabled=off associated=no validated=no. reverse --list at end: UsbFfs tcp:6312 tcp:6312. localStorage savepass still null.
- Reset helper end not called; nothing released.

---
## d2-result.md

STATUS: DONE WITH OBSERVATIONS (rows A-F ran; observations only, no verdicts)

# p2c-d2: lorebook drop, row jump by scroll depth (LC E3000 A0, 3,000 entries, Note 9 phone 2)

## Summary
Driver: BASE\p2c-d2\row.mjs (read-only CDP evaluate sampler; touch drag as in p2b dropm). Raw JSON per row: BASE\p2c-d2\row-<A..F>.json (every sample, full visible-name lists). Screenshots shots\p2c-d2-row-<label>.png (written, not read), p2c-d2-end.png. Guard log BASE\run\adb-commands.log. Net-status at start and end: wifi_enabled=off associated=no validated=no. No adb input, no settings change, no send, no PIDs started. Scroller = .setting-area (found as nearest overflow-y ancestor of [data-window-list]); clientHeight 774. Console/exception logs: 0 in every row.
Note: the list starts 286 px below the scroller top at scrollTop 0 (header above it); "topOff" is wrapper rect.top minus scroller rect.top of the first wrapper whose bottom is below the scroller top.
Note: offsetHeight of wrappers read 34 in every sample (8 consecutive wrappers around the top, before and after, every row), not 39 or 48. Mid-drag the dragged row read 43. Spacer heights per hidden row: 142,224 / 2,963 hidden rows = 48 px.
Note: entry order was not original at start: first 15 read LB-0,1,9,6,3,4,5,7,8,2,10,11,12,13,14 (leftover of earlier runs).

## Per row (top = first wrapper below the scroller top edge; "samples" = before, mid-drag, then 0/50/150/350/700/1500/3000 ms after touchEnd; actual ms in JSON, 0 ms sample read at 254-348 ms real)
| row | scrollTop before -> after | top row before | top row 0-350 ms | top row 700-3000 ms | mounted keys before | mounted keys 0-350 / 700+ | spacers px before | spacers 0-350 / 700+ |
|---|---|---|---|---|---|---|---|---|
| A top | 0 -> 0 | LB-0 (key 0) | LB-0 | LB-0 | 0..36 (37) | 0..16 (17) / 0..36 | 142,224 | 143,184 / 142,224 |
| B | 5,000 -> 5,000 | LB-123 off -20.8 | LB-99 off -2.6 | LB-104 off -21 | 101..168 (68) | 96..123 (28), 96..124 (29) / 82..149 (68) | 3,936.17 ; 135,888 | 4,608 ; 138,048 then 138,000 / 3,936 ; 136,800 |
| C | 20,000 -> 20,000 | LB-495 off -9.2 | LB-411 off -26.6 | LB-417 off -10.6 | 472..540 (69) | 408..436 (29), 408..437 (30) / 394..462 (69) | 18,913.4 ; 118,032 | 19,584 ; 123,024 then 122,976 / 18,912 ; 121,776 |
| F (2nd drop after C) | 20,000 -> 20,000 | LB-417 off -10.6 | LB-411 off -26.6 | LB-417 off -10.6 (at 700; 58 mounted keys 394..451 at 350) | 394..462 (69) | 408..437 (29-30) / 394..462 | 18,912 ; 121,776 | 19,584 ; 123,024/122,976 (350 ms: 18,912 ; 122,304) / 18,912 ; 121,776 |
| E control | 20,000 -> 20,000 | LB-417 off -10.6 | 0 ms: LB-411 off -26.6; 50 ms on: LB-417 | LB-417 off -10.6 | 394..462 (69) | 0 ms 408..437 (30); 50 ms 394..459 (66); 150 ms 394..461 (68) / 394..462 | 18,912 ; 121,776 | 0 ms 19,584 ; 122,976; 50 ms 18,912 ; 121,920; 150 ms 18,912 ; 121,824 / 18,912 ; 121,776 |
| D bottom | 119,584 -> 142,978 | LB-2979 off -13.5 | LB-2979 off -13.2 | LB-2979 off -13.2 | 2956..2999 (44) | 2956..2999 (44) at every sample | 118,493 (one spacer) | 141,888 (all samples after drop) |

Visible-row index shift (first fully in-view row): A 0 -> 0 (none; row 0 is at the list top). B in view 124 (before) -> 100 at 0-350 ms -> 105 at 700+ (top wrapper 123 -> 99 -> 104). C 496 -> 412 -> 418 (top wrapper 495 -> 411 -> 417). F 418 -> 412 -> 418 (top 417 -> 411 -> 417). E 418 -> 412 (0 ms only) -> 418 (50 ms on). D 2980 -> 2980 (no change in top row; scrollTop itself changed).
scrollHeight: A 143,847 (mid 143,864; 144,119 at 0-350 ms; 143,847 at 700+). B 142,514 -> 143,970/143,956 -> 143,426. C 139,670 -> 143,956/143,943 -> 143,412. F 143,412 -> 143,956/143,943 -> 143,562 (350 ms) -> 143,412. E 143,412 -> 143,943 (0 ms) -> 143,453 (50) -> 143,426 (150) -> 143,412. D 120,358 -> 143,752.
Computed overflow-anchor of every spacer: none, in every sample of every row.
Lists ([data-window-list]) count: 1 in every sample.

## Row details
- A: dragged idx 6 (LB-6) up 3, target idx 3 (LB-3). Before first 12 in view LB-0,1,9,3,4,5,6,7,8,2,10,11 (idx 0..11). Mid-drag in view: 0:LB-0 1:LB-1 2:LB-9 6:LB-6 3:LB-3 4:LB-4 5:LB-5 7:LB-7 ... After at 0..3000 ms first 10 in view: LB-0,1,9,6,3,4,5,7,8,2 (equals mid-drag order). Dragged LB-6 in viewport at 3000 ms: yes.
- B: dragged idx 129 (LB-129, 6th fully in view) up 3, target idx 126. Mid-drag in view 124,125,129,126,127,128,130.. After (700-3000 ms) the viewport showed LB-105.. so rows 124..135 are not in the same positions; LB-129 inside visNames (24 names LB-104..LB-127?? see JSON visNames) at 3000 ms: draggedIn3000 = true. Order check across the jump not made beyond the in-view list in row-B.json.
- C: dragged idx 505 (LB-505, 10th fully in view) down 3, target idx 508. Mid-drag in view 504:LB-504, 506:LB-506, 507:LB-507, 505:LB-505. After: viewport LB-418..; dragged LB-505 inside the scroller viewport at 3000 ms: NO (draggedIn3000 false; visible names LB-417..LB-439).
- F: dragged idx 427 (LB-427) down 3, target idx 430, right after C (about 1 min later, scrollTop still 20,000, no scrolling in between). Mid-drag in view ..426, 428, 429, 427. After 3000 ms in view first 10: 418..426, then 427:LB-428 (equals mid-drag order for these rows). Dragged LB-427 in viewport at 3000 ms: yes (it sits at idx 429, inside the viewport).
- E: no-change control done with the driver (touch down on row idx 427 handle at 500 ms hold, moves of +3,+6,+9,+6,+3,0 px, touchEnd on the original position). Mid-drag in view order unchanged (427:LB-428 428:LB-429 429:LB-427). After the drop: first 10 in view equal the pre-drag order at 50 ms and later; the 0 ms sample (254 ms real) still showed the re-mounted window at LB-412/key 408..437. Dragged row LB-428 in viewport at 3000 ms: yes. So a drop onto its own position also re-mounted (30 -> 66 -> 68 -> 69 wrappers over 0-350 ms) and the top row moved 417 -> 411 -> 417 within 50 ms in this sample set.
- D: dragged idx 2987 (LB-2987, 8th in view) up 3, target idx 2984. scrollTop before 119,584 (max, scrollHeight 120,358 - 774). Mid-drag scrollTop 119,601 (scrollHeight 120,374). After drop at 0 ms (348 ms real) and through 3000 ms: scrollTop 142,978, scrollHeight 143,752, one spacer 141,888, mounted keys 2956..2999 (44, same as before), top row LB-2979 unchanged at offset -13.2. Order after drop in view 2980..2983 LB-2980..2983, 2984:LB-2987, 2985:LB-2984, 2986:LB-2985, 2987:LB-2986, 2988:LB-2988 (equals mid-drag order). Dragged LB-2987 in viewport at 3000 ms: yes. Max scrollTop after the drop = 143,752 - 774 = 142,978: read value equals that.

## Order state left behind
First 15 entries (read after scroll to 0, at end): LB-0, LB-1, LB-9, LB-6, LB-3, LB-4, LB-5, LB-7, LB-8, LB-2, LB-10, LB-11, LB-12, LB-13, LB-14 (identical to the start: A's drop moved LB-6 up 3, which is the same order as before? see below).
Correction note: A's start order already had LB-6 at idx 6 and the start first 12 read LB-0,1,9,3,4,5,6,7,8,2,10,11; after A: LB-0,1,9,6,3,4,5,7,8,2,... and it stays so at the end. Drops B, C, D, E, F rows changed order elsewhere and were not undone:
- B: LB-129 moved from idx 129 to idx 126 (above LB-126, 127, 128).
- C: LB-505 moved from idx 505 to idx 508 (after LB-506, 507, 508).
- F: LB-427 moved from idx 427 to idx 430 region (read in view: 427:LB-428, 428:LB-429, 429:LB-427 mid-drag/after; the control E left this unchanged; target idx 430 was LB-430 per pos, in-view list shows LB-427 at idx 429 after the drop). Before F the in-view order near there was in order 418..429.
- D: LB-2987 moved from idx 2987 to idx 2984 (above LB-2984, 2985, 2986).
- E: no order change.
Extra drops to restore: none (as instructed).

## End state
App in front on the character (chat) screen of LC E3000 A0, sidebar closed (st.mjs: Skip to message box, Sidebar, Send, Menu; shots\p2c-d2-end.png). Left in place: CDP forward tcp:6311 (not removed; app pid unchanged, CDP answered throughout), reverse tcp:6312 (reverse --list: UsbFfs tcp:6312 tcp:6312), mock PID 45072 running (/__ping -> ok mock, openai). Net-status at end wifi_enabled=off associated=no validated=no. Endpoint settings untouched (still 6312 values from d1). Reset helper not called; nothing released.

## Open items
- B and F "order equals mid-drag order" was only checked on in-view rows (first 10); the full in-view lists per sample are in row-<label>.json (inViewIdxNames, visNames).
- Row D: scrollTop changed (119,584 -> 142,978) while the top row stayed the same; the spacer went 118,493 -> 141,888.

---
## d3-result.md

STATUS: DONE (observations only; rows 0-3 ran)

Scripts: BASE\p2c-d3\ (inst.js, drv\d3-send.mjs, cold.ps1, temp.ps1, thermal.log, cold-B2/B3.txt). Raw per send: BASE\p2c-d3\send-<id>.json (W0a, B1, B2, B3, W1, W2, W3). Guard log BASE\run\adb-commands.log. Mock (PID 45072) arrivals: BASE\p2c-d1\arrivals.jsonl, not touched.

## Row 0 preflight
- net-status off/no/no. App was on LC E3000 A0; selected LC Long5000 mem through the UI (goto.mjs, CDP hit-tested clicks). Page header then showed LC Long5000 mem.
- Warm-up send W0a (not counted): mock logged 3 embedding calls (3 inputs), 1 chat. So the persisted cache was already filled; no second send. Temp before 31.3 C.
- W0a: click -> first emb 3754.7, chat request 4809.7, reply done 12800.1, longest long task 3042 ms at 96 ms after click.

## Method notes (observations)
- All times ms since click on the page clock (my capture-phase click listener on button[aria-label=Send], clickT); mock arrival times aligned with the phone/PC skew read per send. Text typed with Input.insertText, Send via hit-tested CDP mouse click. Reply done = the observer h1463 ring-off (same as p2b).
- The chat phases ring holds the newest 2000 records; every send produced more than 2000 `script` records (scriptCount shows 2000 = the cap), so records of the early part are evicted. I polled snapshot() every 100 ms until the first `script` record was seen: in B1-B3 the first poll saw 6 records in the ring (head caught, firstScriptStart valid). In W1-W3 the first poll already saw 2005 records, so the oldest retained record is NOT the first script call; firstScriptStart for W0a/W1-W3 is the oldest retained record, not the true first (marked *). lastScriptEnd is valid for all.
- cacheMix of the retained 2000 script records: 1999 "empty" + 1 "hit" in every send.
- Performance resource buffer was already full (250 before and after each send), so the resource list comes from my own PerformanceObserver (buffered:true).
- Thermal (battery C before each send, from thermal.log): W0a 31.3, B1 31.4, B2 31.6, B3 31.7, W1 31.9, W2 32.0, W3 32.0. Each cold start: 30 s quiet, force-stop rc 0, forward --remove, net-status off/no/no, am start rc 0, new socket (B1 21933; B2, B3 see cold-B*.txt), forward 6311. Page alive 12.0-12.1 s at the probe before send, app inside LC Long5000 mem each time (no re-selection needed; no send other than the counted ones).

## Per send (ms since click)
| id | first script start | first emb arrival | last emb arrival | chat request | emb->chat | chat->reply done | reply done | emb calls | LT max | LT sum (n) | heap MB before>after |
|---|---|---|---|---|---|---|---|---|---|---|---|
| W0a (warm-up) | 2354.2* | 3754.7 | 4219.7 | 4809.7 | 590 | 7990.4 | 12800.1 | 3 | 3042 | 4239 (6) | 50.9>80.3 |
| B1 cold | 24.9 | 5434.5 | 5527.5 | 6126.5 | 599 | 8018.4 | 14144.9 | 3 | 3507 | 4726 (7) | 48.8>47.6 |
| B2 cold | 31.3 | 5684.2 | 5897.2 | 6591.2 | 694 | 8021.0 | 14612.2 | 3 | 3570 | 5012 (7) | 51.0>68.3 |
| B3 cold | 28.9 | 5692.9 | 5950.9 | 6645.9 | 695 | 7984.9 | 14630.8 | 3 | 3555 | 4947 (8) | 49.6>68.5 |
| W1 warm | 559.4* | 2627.9 | 2874.9 | 3155.9 | 281 | 7995.6 | 11151.5 | 3 | 954 | 1804 (7) | 45.8>71.9 |
| W2 warm | 532.6* | 2064.8 | 2272.8 | 2564.8 | 292 | 7879.5 | 10444.3 | 3 | 926 | 1506 (5) | 52.1>72.1 |
| W3 warm | 563.7* | 2997.2 | 3136.2 | 3420.2 | 284 | 7997.4 | 11417.6 | 3 | 932 | 1894 (8) | 81.3>74.7 |

Also per send: first script end (B1 26.2, B2 32.8, B3 30.9); last script end (B1 14139.7, B2 14606.8, B3 14622.4, W1 11147.4, W2 10441.1, W3 11414.4, W0a 12794.6); embedding arrivals B1 5434.5/5493.5/5527.5, B2 5684.2/5808.2/5897.2, B3 5692.9/5852.9/5950.9, W1 2627.9/2733.9/2874.9, W2 2064.8/2159.8/2272.8, W3 2997.2/3053.2/3136.2; first chunk sent by mock = chat request + 6 to 17 ms; streamDone within 160-180 ms before reply done; request bytes B1 73356, B2 75846, B3 77560, W1 79608, W2 81700, W3 84187.

## Long tasks in the send window (start relative to click / duration ms; all with duration >= 150 listed, full list in raw JSON)
- B1: 401/3507, 3977.1/167, 5547.6/554, 6132.6/210 (plus 61 at -1.3, 95 at 75.6, 132 at 14012)
- B2: 414/3570, 4582.6/285, 5946.6/621, 6617.2/218
- B3: 481.9/3555, 4070.4/203, 6018.7/567, 6649.3/244
- W1: 84.2/954, 1112.6/179, 1969.1/230, 2924.7/184
- W2: 82.1/926, 1538.5/195, 2339.7/186
- W3: 74.2/932, 1549.3/235, 2512.3/224, 3184.7/204
- W0a: 96.2/3042, 3754.7/250, 4266.9/521, 4815.5/215
- Long tasks before the click (buffered, since page start): B1 9, B2 11, B3 9; last one ended 1020.6, 917.7, 1071 ms before the click. Warm sends: 21/33/42 cumulative, last ended 30096/14736/27822 ms before the click.
- Long-task window sum, taskMs, scriptMs (CDP metrics delta): B1 scriptMs 2725 taskMs 10412; B2 2793/11068; B3 2844/10815; W1 1987/7163; W2 1981/6746; W3 1986/7247; W0a 2039/9216.

## Resource entries added during the send (name tail, start/end ms since click)
- Cold B1 (16): tiktoken-CG7fnuQZ.js 170.4/177.4; logo_256.png, logo_32.png, logo_16.png 186-201; tiktoken_bg-YjhjrOPs.wasm 208.2/311.6; o200k_base-Be-Vv2jk.js 321.7/362.7; then ipc.localhost fetch entries at 3944.8, 4270.5, 4889.7, 5442.9, 5501.2, 5534.1 (the 3 embedding calls are the last three of these), 7144.4, 9202, 11282.3, 13316.2.
- B2 and B3 also 16 entries, with tiktoken js at 203.0 / 214.1, wasm at 227.7-326.8 / 277.7-395.4, o200k_base js at 334.9-379.3 / 404.1-446.8.
- Warm W1-W3 (13 each): 3 logo png entries, ipc fetch entries; no tiktoken/wasm/o200k entries.

## Row 3
- Tokenizer chunk check (names containing tiktoken, cl100k, o200k, encoder): cold B1, B2, B3: assets/tiktoken-CG7fnuQZ.js, assets/tiktoken_bg-YjhjrOPs.wasm, assets/o200k_base-Be-Vv2jk.js fetched inside the send window (about 170-450 ms after click). Warm W1, W2, W3 and W0a: none in the send window (the older entries show at negative times: the cold fetch, on the same page). cl100k: no entry in any send.
- aiModel name already known from d1 (Custom API, mock-model); not re-read. No setting changed.

## CBS totals by caller (count, ms; per send, chars in raw JSON)
- B1: script 5975/30.2, display 482/6.5, chatvar 10031/29.5, prompt 5/8.8, role-prompt 5015/42.7, other 1/0
- B2: script 5983/31.6, display 485/5.9, chatvar 10035/37.4, prompt 5/8.2, role-prompt 5017/35.2
- B3: script 5987/26.1, display 486/5.2, chatvar 10039/35.4, prompt 5/12.9, role-prompt 5019/35.2
- W1: script 6005/25.1, display 494/6.6, chatvar 10043/38.4, prompt 5/0.7, role-prompt 5021/22.0
- W2: script 6021/41.0, display 501/7.9, chatvar 10047/36.0, prompt 5/0.6, role-prompt 5023/23.5
- W3: script 6019/30.5, display 499/7.9, chatvar 10051/35.7, prompt 5/0.3, role-prompt 5025/20.4
- script record ms sum of the retained 2000 records: B1 252.9, B2 273.0, B3 263.7, W1 281.9, W2 285.1, W3 275.8.

## End state
- App in front on LC Long5000 mem (page header shows it; 4 extra synthetic messages of mine plus earlier ones remain: W0a, B1-B3, W1-W3 texts "d3 <id> <rand>" are in that chat).
- Left in place (OVERRIDE of the common.md end): CDP forward tcp:6311 -> localabstract:webview_devtools_remote_3356 (forward --list also shows phone 1's entry 6272, not mine); reverse tcp:6312 tcp:6312 (reverse --list: UsbFfs tcp:6312 tcp:6312); mock PID 45072 running. net-status at end: wifi_enabled=off associated=no validated=no. Endpoint settings and localStorage untouched (risu-measure-savepass null). Reset helper not called; nothing released.
- Incidents: none (no refusals, no stray input, no exit 89/95/97). Rows not run: none.

---
## d4-result.md

STATUS: DONE (observations only; rows P1, P2, C1, C2 ran; U satisfied)

Scripts/raw: BASE\p2c-d4\ (drv\d3-send.mjs patched copy: optional char-name check and in-script profile spawn; temp2.ps1, cold.ps1, ana.cjs, patch.cjs, patch2.cjs). Raw per send: send-<id>.json (P1, P2, C1a, C1, C2a, C2; plus send-P1-attempt1-noprofile.json). Profiles: cold.cpuprofile, warm.cpuprofile (+ .top.json, .groups.json, .stdout/.stderr.txt). Guard log BASE\run\adb-commands.log. Mock PID 45072 untouched. Profiling inflates times (profile interval 1000 us).

## Method notes (observations)
- Each cold start = cold.ps1 as d3 (30 s quiet, thermal, force-stop rc 0, forward --remove, net-status off/no/no, am start rc 0, new socket, forward 6311 rc 0). Sockets: P1 attempt1 3950, P1 4292, C1 4931, C2 5284.
- P1 attempt 1 (cold, 08:50): the profile child was spawned with stdio ignored and left no output files (child gone after the send script exited; cause not determined). The send itself ran (kept as send-P1-attempt1-noprofile.json: long task 482/3915 ms... see raw). I patched the send script to log the child's stdout/stderr and wait for its exit, then repeated P1 with its own cold start (08:51). Standalone test of the profile tool for 3 s worked (exit 0, 2038 samples); test file removed.
- Profile run: the send script spawns `node cdp-session.mjs 6311 profile --seconds 22 --out ...` (PIDs in BASE\p2c-d4\pids.txt: 55636 attempt 1, 62212 P1, 41564 P2), waits 1000 ms, then does the hit-tested CDP click. profSpawnToClickMs: P1 1006, P2 read from raw JSON (spawn-to-click about 1 s). Profile start itself is a little after spawn (tool connects first). Profile exit {"code":0}.
- Same instrumentation as d3 (inst.js, observer, mock arrivals). Text typed with Input.insertText, Send via hit-tested CDP mouse click. firstScriptStart marked * = oldest retained record, not the first (ring cap 2000).
- Thermal before each timed send (C): P1 32.1/32.2, P2 32.3, C1a 32.4, C1 32.4, C2a 32.5, C2 32.5 (all <= 34.0).
- Page alive at install (ms): P1 12633, P2 88041, C1a 19463, C1 54774, C2a 19474, C2 54855. goto.mjs to LC E0 and LC Long5000 mem: exit 0, closedSidebar true, rows 30.
- C1/C2: no send in LC Long5000 mem before the instrumented one; LC E0 selected before inst.js installed and no message sent there until C1a/C2a.

## Per send (ms since click)
| id | first script start | first emb | last emb | chat request | emb->chat | reply done | emb calls | LT >=150 (start/dur) | LT max | LT sum | heap MB before>after | tokenizer resource entries (start/end) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| P1 cold, profiled | 40.3 | 5709.5 | 5976.5 | 6663.5 | 687 | 14667.1 | 3 | 104/177, 482.3/3854, 4407.1/157, 6044.2/603, 6665.3/266 | 3854 | 5274 | 51.5>74.2 | tiktoken js 280.9/285.8; wasm 303.2/395.5; o200k js 403.2/445.7 |
| P1 attempt 1 (profile produced no output) | 43.4 | 5670.8 | 5935.8 | 6674.8 | 739 | 14634.3 | 3 | 114.3/131(<150), 505.7/3915, 4470.4/197, 5995.2/654, 6683.4/215 | 3915 | 5382 | 49.6>70.5 | tiktoken js 245.3/249.3; wasm 318.5/416.7; o200k js 428.1/465 |
| P2 warm, profiled (30 s idle) | 589.2* | 2119.9 | 2190.9 | 2428.9 | 238 | 10452.3 | 3 | 87.7/1072, 1682.4/239, 2214.5/176, 10889.1/283 | 1072 | 2030 | 46.5>72.4 | none in window (older entries at about -75 s) |
| C1a (LC E0, first send after cold) | 37.8 | none | none | 1059.8 | n/a | 8977.9 | 0 | 343.3/668 | 668 | 809 | 40.1>53.5 | tiktoken js 129.7/134.1; wasm 146.1/256.6; o200k js 266.8/308.3 |
| C1 (Long5000 mem after E0 send, +20 s) | 1903* | 4898.6 | 5071.6 | 5703.6 | 632 | 13743.3 | 3 | 89.5/3077, 3785.8/278, 5108.4/573, 5709.3/209, 13959.7/210 | 3077 | 4748 | 45.7>59.6 | none in window (older -35.2 s) |
| C2a (LC E0) | 36.9 | none | none | 1060.7 | n/a | 8978.5 | 0 | 364.6/670 | 670 | 828 | 39.9>53.3 | tiktoken js 156/161.5; wasm 173.6/263.6; o200k js 271.5/304.8 |
| C2 (Long5000 mem) | 1968.4* | 5094.9 | 5207.9 | 5835.9 | 628 | 13829.1 | 3 | 93.9/3201, 3903.4/212, 5238/568, 5840.1/165, 14164.6/282 | 3201 | 4635 | 45.5>58 | none in window (older -35.2 s) |

Extras: embedding arrivals P1 5709.5/5867.5/5976.5; P2 2119.9/2158.9/2190.9; C1 4898.6/5005.6/5071.6; C2 5094.9/5156.9/5207.9. Request bytes P1 88360, P2 90396, C1a 99856, C1 92490, C2a 100671, C2 94571. Chat to reply done 7918-8040 ms in all. scriptMs/taskMs (CDP metrics delta): P1 2807/11703, P2 1949/7539, C1a 2283/5841, C1 2187/10156, C2a 2340/5919, C2 2114/10127. Long tasks before the click (count): P1 9, P2 21, C1a 14, C1 21, C2a 16, C2 24; last one ended before the click by P1 2113.9 ms, P2 23259.9, C1a 5494.4, C1 19725.6, C2a 4683.2, C2 19758.3. CBS totals by caller per send in raw JSON.

## CPU profile, P1 cold (total 22015 ms sampled; profile started about 1.0 s before the click)
Top 20 self (name | url tail | self ms), from my own aggregation of the .cpuprofile (matches the tool's .top.json for the first rows):
1 (idle) 7755.2; 2 (program) 2354.5; 3 get innerText (native) 1202.1; 4 querySelectorAll (native) 871.3; 5 (garbage collector) 561.6; 6 a | normalize-Cd1cmmbq.js 370.6; 7 wasm-function[47] | tiktoken_bg-YjhjrOPs.wasm 283.8; 8 wasm-function[13] | tiktoken_bg wasm 273.8; 9 get | shared-OSwQ6GN9.js 261.4; 10 Bs | database.svelte-DCB6y_P9.js 256.3; 11 bootPoll (page script) 249.4; 12 structuredClone (native) 178.6; 13 wasm-function[126] | tiktoken_bg wasm 154.2; 14 yt | shared-OSwQ6GN9.js 147.4; 15 now (native) 145.7; 16 k | index-2PFW1Tqw.js 142.7; 17 #h | shared-OSwQ6GN9.js 119.0; 18 wasm-function[8] | tiktoken_bg wasm 113.2; 19 iFe | database.svelte-DCB6y_P9.js 105.7; 20 Hze | database.svelte-DCB6y_P9.js 100.5.
Group sums by url (self ms): idle 7755.2; tiktoken_bg-YjhjrOPs.wasm 2629.8; (program) 2354.5; database.svelte-DCB6y_P9.js 2149.5; (get innerText) 1202.1; shared-OSwQ6GN9.js 1057.1; (querySelectorAll) 871.3; (GC) 561.6; normalize-Cd1cmmbq.js 436.0; (bootPoll) 249.4; index-2PFW1Tqw.js 245.6; (structuredClone) 178.6.
- Self time under tiktoken: whole tiktoken-urls 2729.4 ms (wasm 2629.8, so tiktoken-*.js about 99.6); o200k_base url 0 ms; inclusive of outermost tiktoken frames 2753.3 ms.
- localforage|IDB|indexedDB (function name or url): self 3.7 ms (idb-ejQpWNrJ.js functions l 2.5, i 1.2); inclusive 6.1 ms.

## CPU profile, P2 warm (total 22014 ms sampled; same procedure)
Top 20 self: 1 (idle) 13407.8; 2 (program) 2094.0; 3 a | normalize-Cd1cmmbq.js 559.9; 4 (GC) 441.1; 5 get | shared-OSwQ6GN9.js 248.3; 6 querySelectorAll 227.3; 7 k | index-2PFW1Tqw.js 174.3; 8 Bs | database.svelte 161.4; 9 now 149.0; 10 #h | shared 136.0; 11 structuredClone 123.6; 12 RegExp uuid pattern 113.6; 13 $ | shared 111.0; 14 g | format-DeRxhPf_.js 105.8; 15 yt | shared 101.7; 16 encode (native) 86.9; 17 iFe | database.svelte 81.9; 18 querySelector 72.2; 19 (anon) | database.svelte 67.5; 20 Hze | database.svelte 66.5.
Groups: idle 13407.8; (program) 2094.0; database.svelte 1722.7; shared 968.7; normalize 644.2; GC 441.1; index 269.4; querySelectorAll 227.3; format 188.9; measureExportHold-CB0lLGta.js 169.4; now 149.0; structuredClone 123.6.
- tiktoken urls self 28.9 ms (all wasm); o200k url 0; inclusive 28.9. localforage|IDB|indexedDB self 1.2 ms, inclusive 1.2.
- No "get innerText" or bootPoll entry in the warm top 20 (they are in the cold list).

## Row U / end state
- App in front on LC Long5000 mem (C2 was the last send; header check True). Extra synthetic messages remain in LC E0 (C1a, C2a) and Long5000 mem (P1 attempt 1, P1, P2, C1, C2).
- Profile PIDs 55636, 62212, 41564: verified not running. Nothing else started by me.
- Left in place (OVERRIDE): CDP forward tcp:6311 -> localabstract:webview_devtools_remote_5284 (forward --list also shows phone 1's 6272, not mine); reverse tcp:6312 tcp:6312 (reverse --list: UsbFfs tcp:6312 tcp:6312); mock PID 45072 running. Final net-status: wifi_enabled=off associated=no validated=no. Screenshot shots\p2c-d4-end.png.
- Not changed: endpoint settings, localStorage. Reset helper not called; nothing released.
- Incidents: the first profile attempt produced no files (above). No guard refusals, no stray input.

---
## d5-result.md

STATUS: DONE (observations only)

## Summary
Teardown ran. Endpoints restored through the app Settings UI and read back; plumbing removed.

## Rows
1. net-status start: wifi_enabled=off associated=no validated=no. reverse --list: UsbFfs tcp:6312 tcp:6312. forward --list: 2ac80128013f7ece tcp:6311 -> webview_devtools_remote_5284 (still live; probe returned the app page) and phone 1's 6271 entry (not touched). Model: SM-N960N.
2. Restore via UI (CDP hit-tested click + Input.insertText, scripts in p2c-d5\drv): Settings > Chat Bot > Model: chat URL 6312 -> http://127.0.0.1:6271/v1/chat/completions. Settings > Other Bots > Long Term Memory: embedding custom URL 6312 -> http://127.0.0.1:6271/v1. Panels closed and reopened: reads http://127.0.0.1:6271/v1/chat/completions and http://127.0.0.1:6271/v1. No other field changed; key field (password input) value never read or printed.
3. localStorage risu-measure-savepass: null (unchanged).
4. reverse --remove tcp:6312 and forward --remove tcp:6311 through the guard: no error. reverse --list afterwards: empty. forward --list afterwards: only 29f3cde9193f7ece tcp:6272 (phone 1, not mine). net-status end: wifi_enabled=off associated=no validated=no.
5. App in front on the LC Long5000 mem chat (home/character screen), sidebar closed, settings closed, 0 open dialogs. Screenshots: shots\p2c-d5-start.png, shots\p2c-d5-end.png.

## Notes
- The first Sidebar click by element expression missed (zero-size button); a CDP click at css 22,22 opened it. No stray clicks beyond closing panels (two extra Close taps at 390,20 closed settings then the sidebar-area; no state change seen).
- Mock not killed, reset helper not called, nothing released. No pm clear, no install.

---
## inv-lore.md

STATUS: CONFIRMED mechanism by source reading (VERIFIED); numbers fit (INFERRED arithmetic). No device runtime evidence.

# Summary
The first-row shift (506 -> 412) is a REAL VIEWPORT JUMP caused by (a)+(c) together: after a drop, `recreateStb()` bumps `sorted`, the `{#key sorted}` block destroys and recreates the whole list and its WindowedSegment, and the new segment's per-key measured-height map is empty. Every row is estimated at 48 px again, while scrollTop (owned by the outer scroller, outside the key block) stays 20000. The window is re-derived from scrollTop against the 48 px estimate, so a different row sits at 20000. (b) scroll anchoring is not the cause. Root: measured heights live in a segment-local Map that dies with the key block.

Root-cause paths (all VERIFIED by reading), repo-relative to the worktree C:\Projects\RisuAI\.claude\worktrees\dev-p2c-1208:
- src/lib/SideBars/LoreBook/LoreBookList.svelte:48-50 `recreateStb` does `sorted += 1; await tick()`. It is called at the end of onEnd (line 201), and also for cancel and error paths (98, 132, 137, 148).
- LoreBookList.svelte:345 `{#key sorted}` wraps the container `<div bind:this={ele}>` (346) and the WindowedSegment (351). Bumping `sorted` destroys the old subtree and creates a new one (new `ele`, new WindowedSegment instance, new slot).
- LoreBookList.svelte:351 `height={{ fallback: LORE_ROW_FALLBACK_PX }}` (48, line 35) passes NO `heights` map.
- src/lib/UI/Windowed/WindowedSegment.svelte:51,54-59 with no `heights` prop, `heights = ownHeights`, a `new Map()` created per component instance. It starts empty after the re-key.
- WindowedSegment.svelte:70-73 `segmentLayout(keys, heights, fallbackPx=48, gap)`; src/ts/windowing/listWindow.ts:42-56 uses measured height per key else fallback. Empty map means 3000 * 48 (plus gap) = 144000 px total. Spacers in the scg 0 drop (143,184 = 2983*48; 142,224 = 2963*48) prove fallback 48, gap 0.
- Window: WindowedSegment.svelte:85-89 `segmentWindow(layout, host.bandTop - slot.top, bandHeight, overscan, pins)`; listWindow.ts:68-91 `start = locate(layout, localTop - overscan)`; rows above are one spacer of cumulative height. `localTop` is derived from the scroller's scroll position (`slot.top` is the element's getBoundingClientRect().top, windowHost.svelte.ts:678). So scrollTop 20000 maps to row ~20000/48 = 416 when nothing is measured.
- Before the drop, the 506 rows above had been measured while scrolling there (ResizeObserver, windowHost.svelte.ts:452-477 storing border-box heights in the segment map). Observed first row 506 at 20000 implies about 19904/506 = 39.3 px per measured row (INFERRED; overscan narrow = WINDOW_MIN_OVERSCAN_ROWS 2 * 48 = 96, railConstants.ts:64; wide = 1 band, railConstants.ts:62; listWindow.ts:130-133). After: 19904/48 = 414.7, observed 412 (within list padding p-2 / border offset of a few px, INFERRED). Fits within a row or two.
- New segment start sequence: slot.measured = false after bind (windowHost.svelte.ts:623-631 `measured = !canTellLayout()`), so first render is `pinsOnlyWindow` (WindowedSegment.svelte:85-89, listWindow.ts:97-106): one spacer of the full height, nothing mounted. Then `start()`/`requestRead` (microtask) -> readGeometry sets top and measured -> window derived -> 22-30 rows (narrow phase, `keysChanged` first call calls `narrow()`, windowHost.svelte.ts:633-643) -> after WIDEN_DELAY_MS 150 ms plus a scroll/frame, wide phase gives ~69. That matches 29-30 at 150/350 ms and 69 from 700 ms (INFERRED timing; the exact widen trigger is the widenTimer, line 355-358).
- Host re-bind: the host's `root` is `() => ele` (LoreBookList.svelte:33); start() re-binds when root differs (windowHost.svelte.ts:386-409). The host object and its band state survive; only slot and heights are new.

# Answers to the specific questions
- Initial window: only pinned keys until the element top is read (measured false), then band +/- overscan; narrow overscan 96 px, wide 1 band.
- Row height: fallback 48 until a mounted wrapper's ResizeObserver report stores the border-box height under key = data index (String(i), LoreBookList.svelte:263). Key is a data index, so even a surviving map would be stale after a reorder (rows moved relative to keys).
- Drop: list element replaced and re-keyed (yes), heights lost (yes), window re-derived from the unchanged scrollTop (yes). It is not "reset to the top then re-derived": scrollTop is untouched because the scroller is an ancestor outside the key block (scroller = nearest overflow auto/scroll ancestor, windowHost.svelte.ts:223-231, 399). The scroller's scrollHeight changes from ~117k (measured) to 144k (estimated) which keeps 20000 valid, so no clamp.
- (a) YES, as above but the "rebuild" is the whole segment, not just the window. (b) NO as a cause: spacers carry `overflow-anchor: none` (WindowedSegment.svelte:122) and the old anchor nodes are destroyed; scrollTop stayed 20000, matching no anchoring adjustment (INFERRED from observed scrollTop). (c) YES, re-keying is the trigger. (d) none needed; a drop at scrollTop 0 shows no shift because rows 0..~17 are the same index under either height model (first mounted row is 0 regardless; only the below-spacer changes, e.g. 143,184 -> 142,224 as rows mount).
- User sees a jump: YES. Before the drop the row at the scroller top (20000) is index ~20000/39.3 = ~509 (near the dragged 512, i.e. the user's focus). After, it is index ~20000/48 = ~416. The user sees entries ~416 instead of ~509, a ~94-row content jump (about 3700 px of content). Not a wrapper-only change. After the shift, mounted rows get measured at ~39 px; rows above stay at 48 so the first mounted row stays ~412 (window stable; INFERRED, no fix to the position). The dropped entry itself ends up off-screen.
  Note the "before" wrappers 506..527 are 22 rows, which looks like a narrow-phase snapshot (wide phase would mount ~a band earlier); this does not change the conclusion.

# Smallest candidate cause and fix sketch (no edit made)
Cause: LoreBookList.svelte:351 passes no persistent `heights` map, while `{#key sorted}` (345) rebuilds the segment on every drop/cancel/error.
Candidate fixes (labelled opinion):
1. Keep a component-level `const heights = new Map<string, number>()` in LoreBookList and pass `height={{ fallback: 48, heights }}` so measured heights survive the re-key. Because keys are data indexes, after a successful drop remap or clear the map: simplest is to delete entries from min(draggedIdx, droppedIdx) to max (the reordered span) in onEnd before `recreateStb`, or re-key heights by book identity. Also call pruneHeights(heights, rowKeys) in an effect (caller's responsibility, WindowedSegment.svelte:61-62). Clearing everything would reproduce the jump.
2. Or avoid the `{#key sorted}` rebuild for listKind === 'window' (the key exists to re-sync Sortable, line 48; windowed DOM is Svelte-owned and Sortable could be destroyed/recreated without re-keying), plus keep heights stale-safe as in 1.
3. Or preserve scroll by capturing the first visible key/offset before the key bump and `host.reveal`/scrollBy after (heavier, and wrong when heights shift).
Risk: any fix touches the drag/commit sequence (Sortable DOM revert at 110-116) and the heights-keyed-by-index invariant; stale heights after reorder would mis-size spacers (small drift) rather than empty the list.

# Device measurements that discriminate
Scroller = nearest overflow auto/scroll ancestor of the list container's parent (getComputedStyle walk, windowHost.svelte.ts:223-231). At scrollTop 0, 5000, 20000 and bottom, before and after a drop (and after a cancelled drop that still calls recreateStb), read:
1. scroller.scrollTop, scrollHeight, clientHeight.
2. First and last mounted wrapper `[data-window-key]` (key = data index), and per row `getBoundingClientRect().top - scroller rect top` for the first wrapper, plus which index straddles the scroller top.
3. The two spacer heights (`[data-window-spacer]` style height; `overflow-anchor` computed style).
4. Per-wrapper offsetHeight / getBoundingClientRect().height for ~10 wrappers (are they ~39.3 px? or 48?), and the container's row-gap.
5. Elapsed samples at 0, 50, 150, 350, 700 ms after drop: wrapper count, first key, scrollTop, scrollHeight.
Discrimination: scrollHeight before about 117k and after about 144k (3000 * 48) with first-row key = round((scrollTop - ~96)/48) => stale-height/re-key (a/c). If instead scrollTop changes while the first row stays, it is scroll anchoring (b); if heights stay measured (~39) after the drop and the first row shifts, the cause is elsewhere (e.g. the host root re-bind using a stale `slot.top`). Also check the spacer above the first mounted wrapper == firstIndex * 48 after the drop (confirms fallback; before it will be < firstIndex*48 when rows above were measured at ~39). Also test: scroll down 500 rows, then simply cause a `sorted` bump with no data change (a cancelled drop to the same place) - the same shift should occur without reordering.

# Not checked
No code execution or device runtime evidence. Row height ~39.3 px is derived from the brief's numbers, not measured. The exact widen timing of 69 wrappers rests on reading, not a trace.

---
## inv-cold.md

STATUS: ANSWERED (source only, no device run). Ranking of cold-only costs is INFERRED from source; none was measured.

# Summary
- Checkout read: C:\Projects\RisuAI\.claude\worktrees\dev-p2c-1208 (HEAD c5107bead). Paths below are relative to src/ts there.
- Premise check: the click-to-first-embedding-request stretch is NOT just embedding setup. The first embedding request is sent only after (a) the per-message prompt loop over every sent message, (b) HypaV3 prep and (c) 790 sequential forage reads. The warm first-embedding time of ~2.1 s is therefore the sum of the same stages hot.
- Cold-only candidates, in rank order: (1) token-count cache is per-process memory only, so every one of ~5000 messages is tokenized for real on the first send, and the first call lazy-loads tiktoken + a 1-2 MB BPE JSON and builds the Tiktoken instance; (2) 790 sequential localforage getItem reads against a cold IndexedDB (first open, cold page cache, structured clone of each vector); (3) in-memory script/prompt-pass caches empty (per message cache miss); (4) V8 JIT/first-run of the large paths. Lore, ONNX/transformers, the local embedding runtime and data load of the chat are NOT on this path (see below).
- Nothing on the path persists a cache across processes except the hypaVector forage. So "cold" differs from "warm" through in-process caches and lazy modules, which is a clean story for the 3.5 s vs 0.86 s long-task gap.

# Send path, in order (VERIFIED by reading unless marked)
1. sendChat (process/index.svelte.ts:415): admission, enterSendChat, take, beginInFlight, `hasModuleStubs()` check (472; awaits only if stubs exist), stop deadlines, then sendChatBody (482). Cheap, synchronous bookkeeping. Cold-only: none significant (INFERRED).
2. sendChatBody (945): optional preset chain (1202), group handling (1219; the coldMemberRestore dynamic import at 1240 is group + cold-storage member only, not this character), `DBState.db.statics.messages += 1`, and `entryCtx.chat.message.forEach(v => v.chatId ??= v4())` (1270): a linear pass over all ~5000 messages, no await. Tiny. `new ChatTokenizer` (1400) is a plain object with no init. `safeStructuredClone(DBState.db.promptTemplate)` (1426) small.
3. Chat data: the chat arrives already in `DBState.db` via `subject.resolve()` (1264). I found no first-access store read in the send path itself. Whether the 5000 messages are resident at boot or loaded at character open is decided outside this path (UNCERTAIN; see instrumentation 6). The click-to-request clock starts after the character is open, so a lazy chat load, if any, happened before the click (INFERRED).
4. Lore: `loadLoreBookV3Prompt` (1588). The character has no lorebook (p2 raw report), so this is cheap (INFERRED). Lore embedding is idle-only and not on the send path (inv-cold p2b, section 1).
5. Examples, first message, `runTrigger('start')` (2020): small for this fixture (INFERRED).
6. Message loop (2086-2270): for EVERY entry of `ms` (all sent messages; `makeMs` = splitSentMessages(currentChat.message), 1975) in sequence:
   - `raceAbort(... processScriptFull(... risuChatParser(msg.data ...), 'editprocess', ..., moduleScripts ...))` (2088). risuChatParser runs the CBS parse; processScriptFull consults `promptPassCache`/`scriptCache`, both module-level in-memory Maps (process/scripts.ts:114,117); first pass on a process misses for every message (probe outcome 'miss', or 'empty' when no scripts are configured: scripts.ts:491, in which case there is nothing to cache).
   - inlay regex, `<Thoughts>` and `asset_prompt` regex replaces per message, `Promise.all(assetPromises)` per message (2238).
   - `tokenizer.tokenizeChat(chat)` per message (2256) when `!countMessagesInTrim`. With HypaV3 on, `memoryTakesChats()` is true, so `countMessagesInTrim` is false (2060) and EVERY message is tokenized here, 5000 times. tokenizeChat -> `countTokens` (tokenizer.ts:437) -> `countCache.lookup` (tokenCountCache.ts; plain Map, limits 50,000 entries / 8,000,000 chars, bucket keyed by config) -> on miss `encode()` (tokenizer.ts:83) -> `tikJS` for GPT-style models.
   COLD-ONLY here: the countCache is empty after a process start (all 5000 miss, then hit warm); `encodeCache` (LRU 1500, tokenizer.ts:18) only applies if `db.useTokenizerCaching`; first `tikJS` call does `await import('@dqbd/tiktoken')` plus `await import('@dqbd/tiktoken/encoders/cl100k_base.json')` (1,090,747 bytes on disk in node_modules) or `src/etc/o200k_base.json` (2,325,457 bytes) and constructs `new Tiktoken(bpe_ranks, ...)` (tokenizer.ts:276-302): JSON parse of a 1-2 MB object, WASM instantiate, rank table build. Which encoder applies depends on `db.aiModel` (o200k for gpt4o-class and openrouter/reverse_proxy fallback, cl100k otherwise; tokenizer.ts:135-202); the run's aiModel is not known to me (UNCERTAIN). A single synchronous 2-3 s chunk on a Note 9 is plausible for this one-time init and matches the 3.5 s longest long task (INFERRED, not measured).
   Per-message `await` points yield to the event loop (raceAbort, tokenizeChat), so the ~5000-iteration loop is a run of short tasks and does not itself produce one 3.5 s task unless one iteration is slow; the single big task is more likely the tiktoken init or the forage/vector processing (INFERRED).
7. Depth prompts (2288) and `memoryTakesChats()` branch (2314). `countMessagesInTrim` false so no `totalInSendOrder` recount.
8. HypaV3 stage (2363): `hypaMemoryV3` (hypav3.ts:116) -> `getCurrentHypaV3Preset()`; `settings.useExperimentalImpl` default false (hypaV3Presets.ts:67) so `hypaMemoryV3Main` (hypav3.ts:973) is the path (note: p2b inv-cold cited line numbers 1367-1384 that match `hypaMemoryV3MainExp`/Main region; Main has the same `new HypaProcesserEx` at 1380 and `addSummaryChunks` at 1384, so the conclusion holds for both).
   - `toHypaV3Data(room.hypaV3Data)` (1662): copies 808 summaries.
   - `cleanOrphanedSummary` (1003 / 1688) and `findResumeIndex` (hypaResume.ts:28): O(chats) + O(memos) Map work; then `tokenizer.tokenizeChat(chat)` for each summarized chat to subtract (1021): ~4000+ cache hits by then, cheap (the prompt loop filled the countCache, INFERRED).
   - important/recent summary selection: `tokenizeChat` per summary until the budget fills (uncached summary texts: cold miss for the summaries it touches).
   - chunk split over unused summaries, then `new HypaProcesserEx(db.hypaModel)` and `addSummaryChunks` (1956) -> `addText` (hypamemory.ts:184): per chunk an awaited `forage.getItem(text|model|suffix|tag)` (191), ~790 sequential reads. Only misses are embedded (none, cache filled), then a double loop `texts.filter` over `this.vectors` (198-205; O(n*m)), then returns. `HypaProcesser` constructor is just `localforage.createInstance(HYPA_VECTOR_STORE)` (56), no model load for model `custom`.
   COLD-ONLY here: the first `getItem` in the process triggers localforage `ready()`: open the `hypaVector` IndexedDB database, pick the driver (INFERRED), then 790 reads whose records (vectors, likely 1536-dim arrays or the custom model's dim) are read from disk through the WebView's IDB backend and structured-cloned. Warm: pages are in the browser process cache and the connection is open. This is the second strongest candidate and could well exceed the tiktoken init: 790 awaited round trips to the IDB backend process (INFERRED).
9. Query embedding: `similaritySearchScoredEx` -> `getEmbeds` -> `globalFetch` per query (3 calls; hypamemory.ts:136). First embedding request arrives here. `globalFetch` first-use paths (native fetch plumbing, `currentServiceKey`, `resolveSecret` over the Android bridge) are first-call-cold too but small (INFERRED).
10. Then trim/recheck, ChroMemory capture and the chat request (not part of "first embedding"; the chat request comes ~0.9-1 s after the first embedding in the cold rows, similar to warm ~0.5 s).

# Not on this path (VERIFIED by absence in the send path read, or by the earlier investigation)
- ONNX/transformers/local embedding: `getEmbedsUntracked` takes `custom` -> `globalFetch` (hypamemory.ts:116-136); `localModels.models` branch is for local models only. The `@huggingface/transformers` import in tokenizer.ts:268 is only the Gemma tokenizer.
- Lore recall embedder: idle only (p2b inv-cold section 1).
- Embedding fill: none (cache filled), already settled; do not redo.

# Ranking of cold-only cost (INFERRED; all numbers unmeasured)
1. Tiktoken lazy import + 1-2 MB JSON + Tiktoken build, then ~5000 uncached encodes: the largest candidate for the 3.5 s long task and a large part of the 4-5 s gap. Evidence for: cold-only by construction (countCache and encodeCache are in-process, tokenizer.ts:18,429; no boot-time warm found: grep over ts/bootstrap.ts and globalApi.svelte.ts shows no encode/countTokens call).
2. 790 sequential forage reads on a cold IDB: strong second; also explains why first-embedding is far later than the loop end.
3. Script/prompt pass caches and the CBS parse with no cache warm: 5000 parses of message text (risuChatParser has an early-return for macro-free text, see cbs meter), moderate on a phone.
4. JIT: Note 9 WebView's first run of the large functions; spread over everything, not separable without a profile.
These could overlap: the 4-5 s excess is the sum of 1+2+3(+4) with no single stage proven.

# Candidate mitigations (no edit; cost/benefit; INFERRED benefit)
- Persist per-message token counts keyed by text hash+config (or store counts on the message): removes (1)'s 5000 encodes but needs a persisted-format decision (MC-350 territory); large benefit, high cost/risk.
- Idle-time prewarm after boot of the tokenizer module (`await tikJS('x')` for the current model's encoder): removes the lazy import/build from the send; small code, but spends that CPU at launch (competes with boot, thermal; Note 9). Cheap, good benefit for (1)'s init part, none for the 5000 encodes.
- Idle-time prefill of the in-process countCache for the open character's chat (low-priority slices through the existing task scheduler): removes (1)'s encodes from the send; costs idle CPU/battery and resident memory (cache cap 8M chars); medium.
- Prewarm the hypaVector store (open DB, `keys()` or a first getItem) at idle after boot: removes DB open cost from the send; cheap, but the 790 reads' cold disk cost only moves.
- Replace 790 sequential getItem with one bulk read (single IDB transaction/cursor via `forage.iterate` or `getAll`) or an in-memory index per processor kept across sends: the largest win for (2), both cold and warm (also helps the warm 2.6 s); medium cost, correctness risk low; touches memory subsystem, so gate accordingly.
- Do nothing for cold start: it is one slow first send per process (about 4-5 s extra); weigh against "perf bars are soft".

# Instrumentation to split the 4-5 s on device (existing first, then what is missing)
Existing in a MEASURE build (VITE_RISU_MEASURE=1; process/memory/measureFlag.ts:9) via CDP `Runtime.evaluate` on the page:
- `__risuChatPhases.snapshot()` (process/chatPhaseRing.ts). The handle is installed on globalThis at the first note (push at line 138, `noteCbsParse` at 223). It holds, per processScriptFull call, a `script` record `{mode, t, ms, cache, scans, earlyRejects}` with `t = performance.now()` at finish: for a send, the 5000 `editprocess` records give the loop start (first t minus its ms), loop end (last t) and the cache outcome mix (miss/hit/empty). `cbs` records sum parse count/ms/chars per caller ('prompt', 'role-prompt', 'other'), which isolates CBS cost (item 3). `reset()` before the click; read after. NOTE: it has no tokenizer or forage mark.
- Click time: record `performance.now()` in a capture-phase click listener on the send button (page evaluate before the click) so `script` record t values are on the same clock. Mock log arrival times are on another clock: align with `performance.timeOrigin` and `Date.now()`.
- Gap decomposition from these alone: click->first script `t-ms` (pre-loop work, items 1-5), first->last script `t` (loop incl. tokenization, item 6), last script `t` -> first embedding arrival (HypaV3 prep + 790 reads, items 7-8), embedding -> chat request (9-10). Cold vs warm differences in each segment name the stage. This needs no code change.
- `PerformanceObserver({type:'longtask', buffered:true})` in the page, with `performance.getEntriesByType('resource')` / `'navigation'` to see when the tiktoken JS/WASM/JSON chunks were fetched and their `startTime`/`responseEnd` (shows the lazy import, item 6, as resource entries named after the chunk). Long-task `attribution` in WebView is only a container; low information alone.
- CDP `Profiler.start` / `Profiler.stop` (sampling CPU profile) around the first send, plus `Tracing`/`Performance.getMetrics` (ScriptDuration, TaskDuration): top-down in the profile separates Tiktoken constructor/encode, `risuChatParser`, structured clone/IDB `getItem` and idle. This is the best single measure; a profile at a 1 ms interval over 7 s is moderately heavy (needs the profile written out through CDP, not the page).
- Probe of the IDB cost independent of the send (a separate relaunch trial, since it warms): in the page, `localforage.createInstance({name:'hypaVector'})` is not exposed on globalThis; if the build lacks a handle, use CDP `IndexedDB.requestDatabaseNames` / `requestData` to time the first `requestData` on `hypaVector` after relaunch. Compare with a relaunch where only the send runs. UNCERTAIN whether the default driver name matches (INFERRED).
- Other meters that exist but are unrelated to this split: `__risuSavePassMeter`, `__risuCommitMeter`, `__risuYieldGapMeter`, `__risuNetSignals`, `__risuSaveRequestProbe`, `__risuImportPhases` (grep over ts/storage): use only to rule out saves/commits during the send (the brief's "saves triggered" candidate: not found on the send path before the request; not verified at runtime). `chatPhaseRing.ts` select points (`noteChatSelect`) mark `changeChatTo` start/flushed/bumped, which would show whether character open (chat data load) overlaps the first send after relaunch.
- Missing and would settle the split precisely if a code change is later wanted: `performance.mark/measure` or a `noteStage(name, ms)` around `countTokens` miss path (count + total ms), the first `tikJS` init, `addText` forage loop (count + ms), and `hypaMemoryV3Main` entry/exit. None exists today (grep over tokenizer.ts, hypamemory.ts, hypav3.ts for MEASURE/note*: none, VERIFIED only by reading the imports above, not by an exhaustive grep of every note* call).
- Cheap A/B that needs no instrumentation: after relaunch, run a preview send (arg.previewPrompt, sendChat) or an unrelated send on another small character first: it warms the tokenizer init and script path but not this character's countCache; the first send of the mem character then shows how much of the excess is the one-time init vs per-message encodes vs IDB. Whether a preview send reaches the embedding call is not verified (UNCERTAIN).

# Open items / what would settle
- UNCERTAIN: `db.aiModel` in the run (cl100k vs o200k vs other tokenizer); read it from the page `DBState.db.aiModel` or the fixture.
- UNCERTAIN: whether 5000 chat messages are resident at launch or loaded lazily at character open (not on the send path).
- UNCERTAIN: share of IDB vs tiktoken in the 4-5 s; a CDP CPU profile of the first cold send settles it.

# Scratch artifacts
- None (read-only; this report only).
