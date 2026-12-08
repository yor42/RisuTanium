# Raw results, device batch P2b (2026-12-08)

Verbatim runner and investigator result files (observations by subagents; not judged). Findings: [Findings-2026-12-08-dev-p2b.md](Findings-2026-12-08-dev-p2b.md).

---
## d1-result.md

STATUS: DONE (observations only)

Rows run: all steps in the brief. Scripts: p2b\p2b-d1\ (copied from dev-p2-1208\d2, port 6311, paths p2b).
- Fixture sha256 ef7084f801d13abf...ee80a93, 3145146 bytes: match.
- net-status start: wifi_enabled=off associated=no validated=no. reverse --list rc 0: empty.
- am start MainActivity rc 0. Socket from /proc/net/unix: webview_devtools_remote_27553 (pid 27553). forward tcp:6311 rc 0.
- Pre screenshot shots\p2b-d1-pre.png; app showed Welcome "Step 1 of 6" with notice "No saved data was found..." + OK.
- import.mjs rc 0: clicked OK, Restore a backup, YES twice (Load this backup / Are you sure), file chooser intercepted (selectSingle), File attached size 3145146 n 1. No retries.
- After 12 s: home screen, Characters (11): LC Long5000 nomem, LC Long5000 mem, LC E1000 A0 d20, LC E3000 A100, LC E1000 A100 norec, LC E1000 A100, LC E1000 A20, LC E3000 A0, LC E1000 A0, LC E250 A0, LC E0. Persona Synthetic User.
- Memory-archive notice shown; dismissed by DOM click OK (true).
- Version text: Version 0.1.0-up2026.10.295. localStorage risu-measure-savepass: null (not set).
- Post screenshot shots\p2b-d1-post.png.
- Settings/endpoints not touched.

End: forward --remove tcp:6311 rc 0; forward --list shows only phone 1's entry (29f3cde9193f7ece tcp:6272, not mine); reverse --list empty; net-status wifi_enabled=off associated=no validated=no.
App shows: Roleplay home with Characters (11), no dialogs.
Note: first --out attempt placed after "--" so /proc/net/unix printed to stdout (read-only, harmless). No PIDs left running. Incidents: none.

---
## d2-result.md

STATUS: DONE (observations only)

Scripts/raw: p2b-d2\ (d2-A.txt, d2-B1..B3.txt, d2-W.txt, cold-B*.txt, mock-requests.jsonl, arrivals.jsonl, out\r1\d2-*.json). Mock PID 69288 (pids.txt), flags per d4, started with Start-Process string args; ping ok; stopped, verified gone.

## Setup
- net-status start: wifi_enabled=off associated=no validated=no. Model SM-N960N. reverse --list empty at start. reverse tcp:6312 rc 0.
- App was already running (d1 page, alive 112 s); am start delivered to running instance. Socket webview_devtools_remote_27553, forward 6311 rc 0. 11 LC icons.
- Endpoint redirect through Settings UI (CDP click + Input.insertText): chat Model URL old http://127.0.0.1:6271/v1/chat/completions -> new http://127.0.0.1:6312/v1/chat/completions; embedding custom URL old http://127.0.0.1:6271/v1 -> new http://127.0.0.1:6312/v1.
- Note: first Menu click hit the composer menu (a popup) and was toggled closed; nothing sent. Settings reached via sidebar Menu -> gear.

## Per send (embedding calls = POST /v1/embeddings from MOCK request log since a UTC mark; inputs from driver arrivals, embedInputsBeforeReq; chat = POST /v1/chat/completions count; req = click to chat request arrival at mock, skew-corrected (skew -4063.5 ms); LT = longest long task in the window (ltAll.max); battery temp before the send window)
| send | embed calls (mock log) | embed inputs | chat reqs | req ms | LT ms | temp C before | request bytes |
|---|---|---|---|---|---|---|---|
| A cold send, first ever (page alive ~270 s, no restart) | 19 | 793 | 1 | 13,586.8 | 3,456 | 31.9 | 58,776 |
| B1 cold start 1 (am force-stop, fresh process) | 3 | 3 | 1 | 6,823.9 | 3,573 | 31.9 | 61,256 |
| B2 cold start 2 | 3 | 3 | 1 | 7,801.8 | 3,528 | 32.1 | 63,326 |
| B3 cold start 3 | 3 | 3 | 1 | 7,562.4 | 3,432 | 32.2 | 65,015 |
| W warm send, same page after B3 (30 s idle before) | 3 | 3 | 1 | 2,620.8 | 860 | ~32.3 | 67,512 |
Other numbers read: replyDone A 21,598.5; B1 14,863.4; B2 15,819.4; B3 15,565.9; W 10,609.7 (ms). First embedding arrival: A 4,736.8; B1 5,905.9; B2 6,879.8; B3 6,711.4; W 2,136.8. Battery after sends 32.1-32.5 C (peak read 32.5 at end 32.5). Embedding inputs total from mock = same as the driver (A 793, others 3).
Each cold start: 30 s quiet, cold.ps1 = force-stop rc 0, forward --remove, net-status off/no/no, am start rc 0, new devtools socket (pids 4943, 15753, 17141), forward rc 0, probe showed 11 LC icons (alive 8-12 s). After each restart the app came back already inside the LC Long5000 mem chat (header text confirmed for B1 and again after B3); my click on the home card returned ok:false/r:null (no card), no input sent. Nothing cleared between sends.
Observation, step 2: the first send on the fresh profile did NOT show few calls: 19 calls (793 inputs); sends after each of three cold starts and the warm one showed 3 calls (3 inputs).

## Restore / end
- Chat URL and embedding URL restored through Settings UI; read back after reopening panels: http://127.0.0.1:6271/v1/chat/completions and http://127.0.0.1:6271/v1.
- reverse --remove tcp:6312 rc 0, forward --remove tcp:6311 rc 0; reverse --list empty; forward --list shows only phone 1's entry (29f3cde9193f7ece tcp:6272, not mine); net-status wifi_enabled=off associated=no validated=no. Battery 32.5 C at end. Mock gone.
- App shows home (Roleplay, 11 LC icons) after closing the Settings panel; screenshots shots\p2b-d2-01..05.png (05 end). The LC Long5000 mem chat holds 5 extra synthetic messages ("r1 d2-..."), left as is.
- Incidents: none (no refusals, no stray input, no exit 89/95/97).

---
## d3-result.md

STATUS: DONE (observations only)

# p2b-d3 result: #1506 stage 2 switch row on Note 9 phone 2 (SM-N960N)

## Summary
- Ran: control windows, rep1-rep3 (7 character switches each: E0, E3000 A0, Long5000 nomem as listed first visits; E0, E3000 A0, E0, E3000 A0 revisits), chat creation on LC E3000 A0 (it had 1 chat; second chat created with the sidebar New Chat button), 6 chat switches (3 to chat 2, 3 to chat 1). Every window 75 s (ctl-test 20 s was a driver test). Thermal before each window 31.8-32.4 C (gate 34.0; never waited). Peak seen 32.4 C. Not run: none omitted. Sends: none.
- Meter state: MEASURE build, localStorage risu-measure-savepass previous value null; set to "on" via CDP evaluate, Page.reload (no dialog); at end removed, readback null.
- Start/end net-status: wifi_enabled=off associated=no validated=no. forward 6311 removed (rc 0); reverse --list empty (I added none); forward --list shows only phone 1's entry (not mine). No mock started (port 6312 unused).
- App shows at end: LC E3000 A0 chat view, chat 1 selected, sidebar open (screenshot shots\p2b-d3-end.png). Leftover: LC E3000 A0 now has a second chat (index 1, created for row (a)); not removed.

## Method (commands)
- adb only through p2b-d3\a.ps1 (guard form, ports 6311,6312). Page driver p2b-d3\drv\switch.mjs <label> <char|chat|ctl> <target> 75: resets __risuSavePassMeter, __risuYieldGapMeter, __risuCommitMeter right before the click (resetCheck read back all 0 each time), clicks the rail icon (railPrepare + CDP mouse events) or the sidebar chat button (button[data-risu-chat-idx]), polls pass/slot counts every 250 ms for 75 s, then reads all(), signalSlots(), verdicts(), shadowTally(), signalAcks(), commit and yield meters. Sanitized to numbers/booleans/enum strings; chaId shortened to 8 chars; times relative to click. Per-switch raw JSON: p2b-d3\out\sw\<label>.json; console text p2b-d3\sw-<label>.txt; table p2b-d3\table.md; orchestration run-d3.ps1 (rep1/rep2/rep3), run-chat.ps1 (chatnew, chat).
- The sidebar stayed open through each series (rail icons visible). Force-stop + am start between rep1->rep2 and rep2->rep3 (Relaunch in run-d3.ps1), 40 s settle before the first switch; rep1 ran on the page that was reloaded for the meter (boot character LC Long5000 mem).
- chaId map learned from slot records and screenshot p2b-d3-r1-after-s1.png (E0 icon selected): 51cb4c74 = LC E0, 382c3a9a = LC E3000 A0, 9d87bf11 = LC Long5000 nomem (from selection at s3), 11051186 = LC Long5000 mem (boot character in rep1). Mapping of 9d87bf11 is inferred from s3 selectedChaId.
- Absent fields: slotPassMs does not exist in signalSlots() records (keys read: seq, at, endAt, reason, decisionMs, spanAMs, spanBMs, shadow, hidden, selectedChaId, residents, residentsDelta, chaId, outcome, dirtyRun, signals, signalGlobals, inFlightKinds, commits, lateAt, watchRefused); the table uses decisionMs. The pass record has no field naming a view path; the only marker I can read is split.characters[] (empty array / charactersCount 0 on chat switches).
- Boot-character caveat (observation): after force-stop + relaunch (rep2, rep3) the app came up on the character last selected before (E3000 A0), so in rep2/rep3 the switch "s2-first" to E3000 A0 was to the boot-selected character (visible: r2-s1/r3-s1 outgoing encode lists E3000), not a never-selected one. Only E0 (s1) and Long5000 nomem (s3) are first visits there; in rep1 E0, E3000 A0 and Long5000 nomem are all first visits (boot char was Long5000 mem).

## Table
Columns: label | marked passes after click | each pass: kind#seq@time-after-click duration, n = characters, [name normalizeMs/emitMs, skip flag if set] syncMs | idle-net verdict slots in the 75 s window (count; time, outcome, character judged, decisionMs) | commit records units/totalBytes/ms | long tasks in first 3 s: count/max ms | longest frame gap in first 3 s ms | JS heap MB at 3 s / at end (before-click heap in raw JSON).
Rows r<N>-s1..s7 = character switches (first/revisit named in label); chat-s1..s6 = chat switches (to chat 2 first); chatcreate-after-ctl = 75 s window after New Chat; ctl-1 = no-click control (page idle). Other slot reasons per window (scanBackedOff, verdictSkipped, modulesDue) are in each sw-<label>.txt (SLOTREASONS). Every verdict outcome in all windows was clean except r3-s1-first slot @0.6s = dirty (E0, 69 ms, no click effect separable).

| label | passes | pass detail | verdict slots | commits | LT3s n/max | gap3s | heap |
|---|---|---|---|---|---|---|---|
| chat-s1-to1 | 2 | edit#27@1.0s 46ms n=0 [] sync 44; tick#28@1.8s 375ms n=1 [E3000 189/168] sync 372 | 4 (@4.2s clean E0 91ms; @6.3s clean E3000 411ms; @37.6s clean E0 87ms; @39.7s clean E3000 279ms) | 2u/4948B/116ms | 5/376 | 368 | 52/43.3 |
| chat-s2-to0 | 2 | edit#29@0.9s 51ms n=0 [] sync 44; tick#30@1.6s 110ms n=1 [E0 60/18] sync 106 | 4 (@3.7s clean E3000 444ms; @6.2s clean E0 104ms; @37.2s clean E3000 277ms; @39.4s clean E0 50ms) | 2u/4948B/94ms | 3/81 | 84 | 43.8/41.2 |
| chat-s3-to1 | 2 | edit#31@1.1s 44ms n=0 [] sync 42; tick#32@1.8s 372ms n=1 [E3000 186/168] sync 368 | 4 (@4.2s clean E0 105ms; @6.3s clean E3000 409ms; @37.6s clean E0 85ms; @39.7s clean E3000 249ms) | 2u/4948B/126ms | 6/323 | 317 | 52/43.3 |
| chat-s4-to0 | 2 | edit#33@0.7s 44ms n=0 [] sync 42; tick#34@1.5s 96ms n=1 [E0 53/18] sync 94 | 4 (@3.6s clean E3000 447ms; @6.0s clean E0 91ms; @37.0s clean E3000 245ms; @39.3s clean E0 97ms) | 2u/5013B/131ms | 3/96 | 83 | 43.8/41.3 |
| chat-s5-to1 | 2 | edit#35@0.9s 47ms n=0 [] sync 44; tick#36@1.7s 378ms n=1 [E3000 190/163] sync 373 | 4 (@4.1s clean E0 92ms; @6.2s clean E3000 407ms; @37.5s clean E0 64ms; @39.5s clean E3000 161ms) | 2u/5013B/100ms | 4/298 | 284 | 52.1/43.4 |
| chat-s6-to0 | 3 | tick#37@0.5s 109ms n=1 [E0 56/26] sync 105; edit#38@1.2s 47ms n=0 [] sync 45; tick#39@32.3s 426ms n=1 [E3000 206/198] sync 422 | 4 (@2.9s clean E3000 429ms; @5.3s clean E0 93ms; @36.3s clean E3000 256ms; @38.6s clean E0 111ms) | 2u/5013B/105ms | 4/197 | 186 | 42.1/41.4 |
| chatcreate-after-ctl | 0 |  | 4 (@0.5s clean E3000 437ms; @2.9s clean E0 99ms; @33.9s clean E3000 297ms; @36.2s clean E0 91ms) | - | 2/200 | 201 | 49.8/41.5 |
| ctl-1 | 0 |  | 2 (@28.0s clean L5000m 256ms; @58.7s clean L5000m 256ms) | - | 0/0 | 0 | 43.8/45.8 |
| ctl-test | 0 |  | 1 (@12.7s clean L5000m 253ms) | - | 0/0 | 0 | 47.4/42.9 |
| r1-s1-first | 2 | edit#4@1.3s 383ms n=2 [E0 63/27, L5000m 219/54] sync 378; tick#5@29.0s 429ms n=1 [L5000m 332/72] sync 425 | 4 (@2.2s clean E0 136ms; @4.4s clean L5000m 225ms; @33.4s clean L5000m 253ms; @35.7s clean E0 65ms) | 4u/6904B/53ms | 5/312 | 317 | 55.7/39.4 |
| r1-s2-first | 4 | edit#6@1.5s 342ms n=2 [E0 49/20, E3000 115/134] sync 336; tick#7@2.4s 349ms n=1 [E3000 171/147] sync 344; edit#8@31.1s 345ms n=1 [E3000 179/139] sync 340; tick#9@34.0s 389ms n=1 [E3000 231/138] sync 384 | 7 (@4.8s clean L5000m 238ms; @7.0s clean E0 66ms; @9.1s clean E3000 346ms; @38.5s clean E3000 216ms; @40.7s clean E0 68ms; @71.3s clean E3000 274ms; @73.5s clean E0 69ms) | 4u/5562B/40ms | 9/613 | 637 | 52.3/50 |
| r1-s3-first | 3 | edit#10@1.4s 492ms n=2 [E3000 179/119, L5000n 112/59] sync 485; edit#11@2.5s 298ms n=1 [L5000n 244/36] sync 296; tick#12@3.3s 282ms n=1 [E3000 148/115] sync 279 | 4 (@5.6s clean L5000n 374ms; @8.0s clean E3000 221ms; @38.7s clean L5000n 233ms; @40.9s clean E3000 227ms) | 4u/9070B/38ms | 6/619 | 634 | 63.7/56.8 |
| r1-s4-revisit | 4 | edit#13@1.2s 367ms n=2 [E0 52/17, L5000n 197/60] sync 361; tick#14@2.2s 341ms n=1 [E3000 187/125] sync 337; edit#15@31.1s 96ms n=1 [E0 50/17] sync 93; tick#16@33.7s 344ms n=1 [L5000n 272/46] sync 340 | 7 (@4.5s clean L5000n 246ms; @6.8s clean E0 138ms; @8.9s clean E3000 218ms; @38.1s clean L5000n 221ms; @40.3s clean E0 63ms; @70.9s clean L5000n 243ms; @73.1s clean E0 64ms) | 2u/5751B/61ms | 6/411 | 418 | 67.5/47.4 |
| r1-s5-revisit | 4 | edit#17@1.5s 373ms n=2 [E0 43/20, E3000 112/162] sync 368; tick#18@2.5s 138ms n=1 [E0 53/25] sync 132; edit#19@31.1s 375ms n=1 [E3000 175/155] sync 371; tick#20@34.0s 398ms n=1 [E3000 220/157] sync 393 | 6 (@4.6s clean E3000 384ms; @9.0s clean E0 46ms; @38.5s clean E3000 218ms; @40.7s clean E0 63ms; @71.2s clean E3000 255ms; @73.5s clean E0 68ms) | 2u/4404B/62ms | 7/625 | 651 | 62.6/51.8 |
| r1-s6-revisit | 2 | edit#21@1.0s 369ms n=2 [E0 51/19, E3000 127/148] sync 361; tick#22@1.9s 110ms n=1 [E0 53/23] sync 105 | 4 (@6.1s clean E0 139ms; @28.6s clean E3000 254ms; @39.0s clean E0 65ms; @61.4s clean E3000 235ms) | 2u/5815B/51ms | 6/305 | 301 | 49.7/48.3 |
| r1-s7-revisit | 2 | edit#23@1.2s 109ms n=1 [E0 54/23] sync 102; tick#24@2.4s 104ms n=1 [E0 51/23] sync 101 | 4 (@6.6s clean E0 63ms; @16.8s clean E3000 439ms; @39.6s clean E0 62ms; @49.8s clean E3000 240ms) | 2u/4404B/107ms | 5/413 | 401 | 55.3/51.1 |
| r2-s1-first | 2 | edit#3@1.2s 355ms n=2 [E0 36/25, E3000 113/141] sync 346; tick#4@14.4s 112ms n=1 [E0 56/19] sync 105 | 5 (@2.1s clean E0 106ms; @16.5s clean E3000 239ms; @18.7s clean E0 42ms; @49.2s clean E3000 223ms; @51.4s clean E0 71ms) | 2u/5880B/35ms | 7/334 | 368 | 36.7/32.8 |
| r2-s2-first | 2 | edit#5@1.2s 104ms n=1 [E0 52/17] sync 98; tick#6@1.9s 360ms n=1 [E3000 185/148] sync 356 | 4 (@6.3s clean E3000 363ms; @8.7s clean E0 64ms; @39.2s clean E3000 246ms; @41.5s clean E0 67ms) | 2u/4470B/104ms | 6/416 | 401 | 43.9/35.7 |
| r2-s3-first | 4 | tick#7@1.0s 40ms n=1 [E0 7/18] sync 38; edit#8@1.5s 510ms n=2 [E3000 171/123, L5000n 132/52] sync 505; edit#9@2.6s 305ms n=1 [L5000n 230/51] sync 302; tick#10@32.5s 389ms n=1 [L5000n 318/43] sync 385 | 4 (@3.4s clean L5000n 408ms; @5.9s clean E3000 208ms; @36.9s clean L5000n 237ms; @39.2s clean E3000 230ms) | 2u/7974B/45ms | 6/670 | 682 | 58.8/42.4 |
| r2-s4-revisit | 4 | edit#11@1.2s 336ms n=2 [E0 47/19, L5000n 181/49] sync 331; tick#12@2.2s 116ms n=1 [E0 42/43] sync 112; edit#13@31.2s 81ms n=1 [E0 40/15] sync 79; tick#14@33.9s 330ms n=1 [L5000n 252/57] sync 327 | 7 (@4.3s clean E3000 239ms; @6.5s clean L5000n 244ms; @8.8s clean E0 155ms; @38.3s clean L5000n 236ms; @40.5s clean E0 74ms; @71.5s clean L5000n 265ms; @73.8s clean E0 99ms) | 2u/5946B/28ms | 5/343 | 384 | 45.2/40 |
| r2-s5-revisit | 4 | edit#15@1.4s 380ms n=2 [E0 56/19, E3000 121/144] sync 373; tick#16@2.4s 103ms n=1 [E0 51/22] sync 98; edit#17@30.9s 286ms n=1 [E3000 117/151] sync 284; tick#18@33.8s 315ms n=1 [E3000 164/133] sync 311 | 6 (@4.5s clean E3000 370ms; @9.0s clean E0 88ms; @38.2s clean E3000 235ms; @40.4s clean E0 90ms; @71.3s clean E3000 267ms; @73.6s clean E0 111ms) | 2u/4535B/68ms | 7/493 | 501 | 58.3/44 |
| r2-s6-revisit | 2 | edit#19@1.1s 360ms n=2 [E0 48/18, E3000 126/150] sync 356; tick#20@2.6s 97ms n=1 [E0 50/18] sync 92 | 3 (@6.8s clean E0 136ms; @29.6s clean E3000 218ms; @40.1s clean E0 97ms) | 2u/5946B/70ms | 6/360 | 370 | 41.8/40.3 |
| r2-s7-revisit | 2 | edit#21@1.2s 91ms n=1 [E0 45/17] sync 88; tick#22@2.0s 375ms n=1 [E3000 183/173] sync 372 | 4 (@4.4s clean E0 109ms; @6.5s clean E3000 430ms; @37.8s clean E0 100ms; @40.0s clean E3000 264ms) | 2u/4600B/112ms | 6/373 | 384 | 50.8/42.9 |
| r3-s1-first | 3 | tick#3@0.7s 44ms n=1 [E0 10/18] sync 42; edit#4@1.3s 326ms n=1 [E3000 159/137] sync 317; tick#5@15.2s 399ms n=1 [E3000 200/173] sync 395 | 5 (@0.6s dirty E0 69ms; @4.7s clean E0 160ms; @19.7s clean E3000 114ms; @38.3s clean E0 95ms; @52.8s clean E3000 266ms) | 2u/6010B/63ms | 4/338 | 368 | 42.9/32.5 |
| r3-s2-first | 2 | edit#6@1.2s 361ms n=2 [E0 42/18, E3000 120/149] sync 357; tick#7@2.2s 97ms n=1 [E0 48/18] sync 93 | 4 (@6.4s clean E0 87ms; @8.5s clean E3000 402ms; @39.8s clean E0 93ms; @41.9s clean E3000 293ms) | 2u/4599B/73ms | 8/400 | 401 | 40.2/35.3 |
| r3-s3-first | 4 | tick#8@1.0s 200ms n=1 [E3000 76/110] sync 195; edit#9@1.7s 463ms n=2 [E3000 132/117, L5000n 114/80] sync 458; edit#10@2.8s 278ms n=1 [L5000n 221/38] sync 276; tick#11@33.1s 405ms n=1 [E3000 246/139] sync 402 | 4 (@3.6s clean E3000 238ms; @5.9s clean L5000n 395ms; @37.6s clean E3000 246ms; @39.8s clean L5000n 256ms) | 2u/8168B/49ms | 9/628 | 637 | 58/42.2 |
| r3-s4-revisit | 4 | edit#12@1.3s 312ms n=2 [E0 37/16, L5000n 190/37] sync 310; tick#13@2.2s 322ms n=1 [E3000 173/126] sync 319; edit#14@31.1s 95ms n=1 [E0 48/18] sync 91; tick#15@34.3s 321ms n=1 [L5000n 264/36] sync 317 | 7 (@4.5s clean L5000n 229ms; @6.8s clean E0 160ms; @8.9s clean E3000 229ms; @38.7s clean L5000n 237ms; @40.9s clean E0 88ms; @71.9s clean L5000n 239ms; @74.2s clean E0 102ms) | 2u/6075B/35ms | 7/335 | 451 | 44/43.3 |
| r3-s5-revisit | 4 | edit#16@1.4s 325ms n=2 [E0 47/18, E3000 116/126] sync 322; tick#17@2.3s 105ms n=1 [E0 49/17] sync 101; edit#18@31.2s 342ms n=1 [E3000 174/143] sync 339; tick#19@34.1s 334ms n=1 [E3000 188/126] sync 331 | 6 (@4.4s clean E3000 391ms; @8.9s clean E0 92ms; @38.6s clean E3000 245ms; @40.8s clean E0 98ms; @71.8s clean E3000 276ms; @74.1s clean E0 108ms) | 2u/4664B/43ms | 6/503 | 501 | 55.1/43.9 |
| r3-s6-revisit | 3 | tick#20@0.6s 262ms n=1 [E3000 109/135] sync 252; edit#21@1.5s 321ms n=2 [E0 50/17, E3000 117/114] sync 317; tick#22@32.0s 98ms n=1 [E0 48/21] sync 95 | 3 (@4.9s clean E3000 258ms; @36.2s clean E0 168ms; @38.4s clean E3000 258ms) | 2u/6141B/34ms | 7/330 | 317 | 40.4/39.4 |
| r3-s7-revisit | 2 | edit#23@1.1s 94ms n=1 [E0 50/17] sync 91; tick#24@2.4s 321ms n=1 [E3000 172/133] sync 318 | 4 (@4.7s clean E0 108ms; @6.9s clean E3000 392ms; @38.2s clean E0 92ms; @40.3s clean E3000 273ms) | 2u/4730B/122ms | 5/357 | 368 | 50.8/42.9 |

## Observations (no interpretation)
- Chat switches (6/6): first pass is kind edit with n=0 characters, 42-51 ms, followed 0.7-0.8 s later by a tick pass encoding exactly one character (E3000 A0 at 353-378 ms when the target chat was chat 2; E0 at 71-110 ms on to-chat-1, i.e. a different character from the selected one). chat-s6 showed the tick first (E0, 0.5 s) then edit n=0 then a tick of E3000 at 32.3 s.
- Character switches: the first edit pass after the click encodes two characters (n=2, outgoing and target) in most character-switch rows (see table per row); some rows show n=1 edit (r1-s7, r2-s2, r2-s7, r3-s1, r3-s7: target E0 or E3000 only, ~91-109 ms for E0) and a follow-up tick 1-2 s later.
- Each switch window held 3-7 verdictClean slots (reason verdictClean) plus 24-27 verdictSkipped and 0-8 scanBackedOff and 1-2 modulesDue; no verdictDirty except r3-s1 @0.6s; no verdictUnknown. Control (no click): 2 verdictClean in 75 s.
- Commit meter: one record per switch window, units 2-4, totalBytes 4404-9070, 28-131 ms.
- Raw per-switch JSON holds shadowTally, signalAcks, yield meter records and full slot lists.


---
## d4-result.md

STATUS: DONE WITH OBSERVATIONS (Leg A, mid-list variant, Leg B and Leg C ran; observations only, no pass/fail judging)

# p2b-d4: #1543 lorebook reorder re-mount, Note 9 phone 2 (SM-N960N, serial 2ac80128013f7ece)

## Summary
- Leg A: 4 CDP-touch drops on LC E3000 A0 (3,000 entries), scrollTop 0, data idx 6 dragged up 3 rows each. After every drop the old list element was disconnected, 0 tagged survivors, the list was never empty: 17 wrappers (spacer 143,184 px) at the 150 and 350 ms polls, 37 wrappers (spacer 142,224) at 700, 1500, 3000 ms. Order after drop equalled the mid-drag order each time. Wheel steps and close/reopen showed rows each time.
- Mid-list variant: entry idx 512 dragged DOWN 3 rows at scrollTop 20,000: list element replaced, never empty (29-30 wrappers at 150/350 ms, 69 at 700+), order after drop equalled mid-drag order (511, 513, 514, 512 read after the drop). Observed in this one: scrollTop stayed 20,000 but the mounted/visible rows changed from LB-506..527 to LB-412..433, and the spacer sizes changed (18,924 / 117,552 before; 19,584 / 123,024 at 150 ms; 18,912 / 121,776 at 700+).
- Leg B: no existing character has 1-60 lore entries (9 of 11 have 250-3000 entries, 3 characters show "No lorebook" ... see survey). Created character "P2B Small Lore" with 12 lore entries via the app UI. 3 CDP-touch drops: wrappers 12 after every drop (never empty), order after drop equalled mid-drag order, old list element disconnected each time; reopen once: 12 rows.
- Leg C: app left on LC E3000 A0, Character tab > Lorebook, sidebar open, scrollTop 0 (first 8 entries LB-0..LB-7 in original order).

## Setup (guard form via p2b-d4\a.ps1, ports 6311,6312; log p2b\run\adb-commands.log)
- net-status rc 0 `wifi_enabled=off associated=no validated=no`; reverse --list rc 0 (empty); shell dumpsys battery rc 0: temperature 318 (31.8 C), level 100; shell getprop ro.product.model rc 0 SM-N960N; pidof rc 0 17827; grep webview_devtools /proc/net/unix rc 0 `@webview_devtools_remote_17827`; forward tcp:6311 localabstract:webview_devtools_remote_17827 rc 0.
- Start state (shots\p2b-d4-start.png): LC E3000 A0 chat view, sidebar open (state left by d3 batch). Opened Character tab, Lorebook (shots\p2b-d4-sb-Lorebook.png read: LB-0.. rows, panel top). 37 mounted rows, one spacer 142,224, scrollHeight 143,847, scrollTop 0.
- Drivers copied from dev-p2-1208\d3 to p2b\p2b-d4 (lib, cdp, nav, goto, drop, open, wheel5, reopen2, clickb, observer.js); ports 6311, shot prefix p2b-d4-. New: st, scrollto, dropm (in-view row list instead of first 15), survey, clicktxt, typename, addlore, wheelb. CDP evaluate stays read-only except for tagging properties (__t) on DOM elements. No endpoint redirect needed (no send/mock rows); port 6312 unused, no PIDs started.

## Leg A drops (`node drop.mjs <n> 6 3 shot`, rc 0, logs [] in all)
Before each drop: 37 wrappers/Remove, spacer 142,224, scrollTop 0, scrollHeight 143,847, 1 list, all 37 tagged.
| drop | first 15 before | mid-drag first 15 | after (3000 ms) first 15 |
|---|---|---|---|
| 1 | LB-0..14 in order | LB-0,1,2,6,3,4,5,7.. | LB-0,1,2,6,3,4,5,7.. |
| 2 | LB-0,1,2,6,3,4,5,7.. | LB-0,1,2,5,6,3,4,7.. | LB-0,1,2,5,6,3,4,7.. |
| 3 | LB-0,1,2,5,6,3,4,7.. | LB-0,1,2,4,5,6,3,7.. | LB-0,1,2,4,5,6,3,7.. |
| 4 | LB-0,1,2,4,5,6,3,7.. | LB-0,1,2,3,4,5,6,7.. | LB-0..LB-14 in order (original) |
Mid-drag state each drop: 38 wrappers (37 tagged + 1 mirror), old list connected.
Polls after touchEnd (actual ms drops 1/2/3/4), identical pattern in all 4: 
| poll | actual ms | wrappers = Remove | lists | old list connected | tagged survivors | spacer px | scrollTop |
|---|---|---|---|---|---|---|---|
| 150 | 359/313/318/314 | 17 | 1 | false | 0 | 143,184 | 0 |
| 350 | 361/361/360/363 | 17 | 1 | false | 0 | 143,184 | 0 |
| 700 | 712/723/728/729 | 37 | 1 | false | 0 | 142,224 | 0 |
| 1500 | 1520/1538/1543/1516 | 37 | 1 | false | 0 | 142,224 | 0 |
| 3000 | 3031/3035/3024/3031 | 37 | 1 | false | 0 | 142,224 | 0 |
Order at 150..3000 ms equalled each drop's after column. Events per drop: pointerdown, touchstart, pointerup (listener duplicates accumulate: counts grow per script); no dragstart/drop. Shots p2b-d4-drop-1..4.png written (not read). After drop 4 the order was back to LB-0..LB-14.

## Wheel and reopen (Leg A)
`node wheel5.mjs` (mouseWheel deltaY 400 x5, 800 ms apart): scrollTop 400/800/1200/1600/2000; wrappers = Remove 49/60/68/69/68; mounted idx 0..48, 0..59, 4..71, 15..83, 27..94; spacers [141,648], [141,120], [138; 140,544], [516; 139,968], [929; 139,440]; 1 list at every step. `wheelb.mjs` (deltaY -400 x5): scrollTop 1600/1200/801/401/1, wrappers 69/68/60/49/37, spacer at scrollTop 1 = 141,435 (earlier at scrollTop 0 and after reopen 142,224).
Reopen (reopen2.mjs): before close 37 wrappers, first 15 LB-0..LB-14 in order; Basic Info click -> 0 wrappers; Lorebook click -> after 2.5 s 37 wrappers/Remove, order unchanged, spacer 142,224.

## Mid-list variant (scroll to 20,000 with mouseWheel in steps, then `node dropm.mjs m1 512 -3 shot`, rc 0)
- Before: scrollTop 20,000, scrollHeight 139,166, 68 wrappers, spacers [18,924; 117,552], in view LB-506..LB-527 (idx 512 at y 225, target idx 515), logs [].
- Mid-drag: 69 wrappers (68 tagged + mirror), old list connected, order 510, 511, 513, 514, 512(mirror), 515...
- Polls: 150 ms (actual 309): 29 wrappers, spacers [19,584; 123,024], old list disconnected, 0 tagged, visible rows idx 412..433; 350 ms: 30 wrappers; 700/1500/3000 ms: 69 wrappers, spacers [18,912; 121,776], rows 418..438 visible, scrollTop 20,000 at every poll. List never empty.
- Order check after the drop (scrolled to 23,000): idx 511 LB-511, 512 LB-513, 513 LB-514, 514 LB-512, 515 LB-515: equals mid-drag order. Not at the original position in the viewport: the 3000 ms view showed LB-418.. at scrollTop 20,000 where LB-506.. had been before.
- Restoring order (extra drops, each also re-created the list and left rows mounted): m2 (512 at idx 514 dragged up 3, scrollTop 23,000) -> LB-512 landed at idx 511 (one slot too high: 510, 512, 511, 513, 514); m3 (idx 511 down 1, target = adjacent row) -> no order change, list re-mounted anyway (29 wrappers at 150 ms, 68 at 700+); m4 (idx 512 up 1) -> order back to original (511=LB-511, 512=LB-512, 513, 514). Final in-view read at scrollTop 23,901: LB-499..LB-520 in order. Positions outside the ones I read are untouched by me.

## Leg B survey (read-only; `node survey.mjs` opens each character's Sidebar > Character > Lorebook, reads wrappers/spacer/scrollHeight; no edits)
| character | result |
|---|---|
| LC E0 | "No lorebook", 0 rows, scrollHeight 774 |
| LC E250 A0 | windowed: 37 mounted, spacer 10,224, scrollHeight 11,847 |
| LC E1000 A0 / A20 / A100 / A100 norec / E1000 A0 d20 | windowed: 37 mounted, spacer 46,224, scrollHeight 47,847 |
| LC E3000 A0 / A100 | windowed: 37 mounted, spacer 142,224, scrollHeight 143,847 |
| LC Long5000 mem / nomem | "No lorebook" |
(An earlier survey pass with the sidebar closed read hidden DOM and is not used.) Only 11 characters existed; none with 1 to 60 entries.

## Leg B creation (through the app UI, CDP mouse and Input.insertText)
- Sidebar rail scrolled to the bottom, "Add Character" (rail plus button) -> dialog "Add Character": Choose from RisuRealm / Import Character / Create from Scratch / Create Group Chat / Cancel. Clicked "Create from Scratch" (shots p2b-d4-create1.png read): a 12th rail icon with empty name was created and selected.
- Basic Info, typed "P2B Small Lore" in the "Character name" field (readback value "P2B Small Lore").
- Lorebook > Character tab > "Add" (plus) x12. For each entry i=1..12: opened, set Name "SL-i", Activation keys "k<i>", Prompt "t<i>" (readback each time `["SL-i","k<i>","t<i>"]`), collapsed. Final list SL-1..SL-12 (shots p2b-d4-addlore-12.png written, not read). 12 wrappers, 12 Remove buttons, no spacer, scrollHeight 774, same wrapper/idx DOM as the large list.
- Drops (`node drop.mjs`, rc 0 except the first attempt of s3 which printed NOT HITTABLE, rc 3, because idx 10 down 2 had no target row; nothing was sent):
| drop | args (from idx, up) | mid-drag first rows | after at 150..3000 ms |
|---|---|---|---|
| s1 | 5, 2 | SL-1,2,3,6(mirror pos),4,5,7.. (13 wrappers) | 12 wrappers every poll; SL-1,2,3,6,4,5,7,8,9,10,11,12; old list disconnected, 0 tagged survivors, new elements 12 |
| s2 | 7, 3 | ..3:SL-6, SL-8, SL-4, SL-5, SL-7.. | 12 wrappers every poll; SL-1,2,3,6,8,4,5,7,9,10,11,12 |
| s3 | 4, -2 (down 2) | ..SL-6, SL-4, SL-8, SL-5, SL-7.. | 12 wrappers every poll; SL-1,2,3,6,4,8,5,7,9,10,11,12 |
Wrappers at 150 ms were already 12 (actual 168/172/180 ms); lists 1; spacers none; scrollTop 0; logs [] each. Reopen (reopen2.mjs): before 12 wrappers; Basic Info -> 0; Lorebook -> 12 wrappers, order SL-1,2,3,6,4,8,5,7,9,10,11,12 (unchanged). Console errors/exceptions: none.

## Leg C
`node survey.mjs "LC E3000 A0"` then `scrollto.mjs 0`: LC E3000 A0 selected (rail marker on its icon), sidebar open on Character tab > Lorebook, scrollTop 0, 37 wrappers, spacer 142,224, scrollHeight 143,847 (shots\p2b-d4-final.png read). Nothing else closed. Final order of the first 8 entries of E3000 A0: LB-0, LB-1, LB-2, LB-3, LB-4, LB-5, LB-6, LB-7 (original order).
The orchestrator has the app in this state; the CDP forward was removed after (the maintainer's by-hand drag needs no CDP).

## Leftovers
1. Created character "P2B Small Lore" (12th rail icon, 12 lore entries SL-1..SL-12 with keys k1..k12, prompts t1..t12); current order SL-1,2,3,6,4,8,5,7,9,10,11,12. Not removed.
2. LC E3000 A0 lorebook order: drops 1-4 net zero; m1-m4 net zero (only LB-511..LB-514 region read after; it matched the original there). No other edits.
3. Screenshot p2b-d4-reopen.png was written twice (Leg A reopen and Leg B reopen used the same name); the first one is overwritten.
4. localStorage/savepass not touched; model and embedding endpoints not touched (no send rows).

## End
`forward --remove tcp:6311` rc 0; `reverse --list` rc 0 empty (I added none); forward state: 6311 no longer answered (other forward lines belong to phone 1 and were not touched); net-status rc 0 `wifi_enabled=off associated=no validated=no`; battery temperature 321 (32.1 C), level 100 (start 318). No PIDs started by me. No guard refusals (89/92/93/95/97) and no PICK-LOCK. App in front.

---
## d5-result.md

STATUS: DONE WITH OBSERVATIONS (positive control, Leg A custom URL x2 sends, Leg B hosted openai3small with empty key x1 send; all settings restored). Observations only, no pass/fail. #1389 row 1 and row 4 NOT RUN by design.

# p2b-d5: #1389 Lore Plus no-request control, Note 9 phone 2 (SM-N960N, 2ac80128013f7ece)

Method copied from dev-p2-1208\d6-result.md (scripts from dev-p2-1208\d6\drv, mock from p2b-d2\mock-1463-lb.mjs; own folder p2b\p2b-d5\, ports 6311 CDP / 6312 mock). English UI. Observer = the mock's own request log (p2b-d5\mock-requests.jsonl, arrivals.jsonl) plus a CDP Network capture (p2b-d5\net.jsonl, method+host+path only, netcap.mjs).

## Setup
- net-status start: `wifi_enabled=off associated=no validated=no`. getprop ro.product.model = SM-N960N. dumpsys battery temperature 313 (31.3 C). reverse --list empty. pidof 17827 (app already running, LC E3000 A0 lorebook sidebar open). `forward tcp:6311 localabstract:webview_devtools_remote_17827` rc 0; `reverse tcp:6312 tcp:6312` rc 0.
- Mock started with string args, PID 24456; netcap PID 57044 (both in p2b-d5\pids.txt). First mock line = my own GET /__ping (07:46:09Z).
- Page: tauri.localhost, 11 LC icons plus the extra "P2B Small Lore" character on the rail.
- Start state of E3000 A0 lorebook list (not touched by me): order LB-0, LB-1, LB-9, LB-3, LB-4, LB-5, LB-6, LB-7, LB-8, LB-2, LB-10... (screenshot p2b-d5-01-start.png); noted only because d4 reported it left in original order.

## Setting values (old -> new -> restored read-back; keys never printed, key field empty throughout)
| Setting | Old (read) | New | Restored, read back after reopening the panel |
|---|---|---|---|
| Settings > Advanced Settings > Enable Experimental Features | false (default) | true (read back true, shot 14) | false |
| Settings > Chat Bot > URL | http://127.0.0.1:6271/v1/chat/completions | http://127.0.0.1:6312/v1/chat/completions | http://127.0.0.1:6271/v1/chat/completions |
| Other Bots > Long Term Memory > custom embedding URL | http://127.0.0.1:6271/v1 | http://127.0.0.1:6312/v1 | http://127.0.0.1:6271/v1 |
| LTM Embedding model select | custom | openai3small (leg B) | custom (native popup tap `input tap 500 1978`, rc 0) |
| LTM embedding model name / key field | mock-embed / password field length 0 | unchanged / length 0 | mock-embed / length 0 |
| Chat model name (Chat Bot) | mock-model | unchanged | mock-model |
| LC E250 A0 Lorebook > Settings "Use Global Settings" | true | unchanged | true |
| LC E250 A0 Lorebook > Settings "LoreBook+" | false (read while experimental was on) | true (read back true) | false (read back false, toggled while experimental was still on, BEFORE switching experimental off, so the toggle was visible and read; after experimental off the toggle is hidden and was not re-read) |
Order used: Lore Plus off first (read false), then embedding model, URLs, then experimental off. Settings entries "Entries per message" showed 3 (not changed).

## Positive control (A0): experimental off (Lore Plus unreachable), LC Long5000 mem
- Command: `node drv\send6.mjs "synthetic probe A0 one two three"` (composer text via value setter, hit-tested CDP click on Send at 07:48:13.604Z). send6 crashed at its arrival-file read (arrivals.jsonl did not exist yet, same as in d6; the click had been sent); results read from the mock files afterwards.
- Mock (mock-requests.jsonl, 07:48:17-18Z): POST /v1/embeddings x3 (bodies 49, 2038, 65 bytes, 1 input each); POST /v1/chat/completions x1 (69,204 bytes, stream true, messages 165, lbmarks 0); streamdone 07:48:26 approx (arrivals t 1796716106029).
- CDP capture 07:48:13-07:48:40Z: only ipc.localhost /plugin%3A__TAURI_CHANNEL__%7Cfetch (POST 19, OPTIONS 5). No embeddings path, no 127.0.0.1:6312 host, no external host. Screenshot p2b-d5-12-A0-after.png.

## Leg A: Lore Plus on, experimental on, custom-URL embedding model, LC E250 A0
- Status line text (DOM and screenshot p2b-d5-17-lore-on.png), verbatim: `Keywords only: custom embedding models aren't supported for matching by meaning.`
- Send 1: `synthetic probe A1a thakgwikeshzor one two`, click 07:50:45.043Z. Mock: 1 POST /v1/chat/completions (99,657 bytes, stream, messages 155, lbmarks 3); POST /v1/embeddings 0. send6 dialog probe []. Screenshot 18 not read.
- Send 2: `synthetic probe A1b thakgwikeshzor three four`, click 07:51:18.409Z. Mock: 1 POST /v1/chat/completions (99,863 bytes, stream, messages 154, lbmarks 3); POST /v1/embeddings 0. Dialogs [].
- CDP capture 07:50:40Z to 07:51:40Z: only ipc.localhost fetch lines (POST 29, OPTIONS 8 for both sends together); no embeddings path, no 127.0.0.1:6312, no external host.

## Leg B: hosted openai3small, empty key, Lore Plus still on, LC E250 A0
- Select opened via CDP click (native popup, shot p2b-d5-20b-select-open.png), picked "OpenAI text-embedding-3-small" with guard `shell input tap 500 1356` (rc 0, coordinates read from screenshot). Select value read `openai3small`; password field length 0; page shows "OpenAI API key", "No key", empty field, "No connection yet. A key typed here is saved as a new connection." (shot 21). Nothing typed into the key field.
- Status line (DOM and screenshot p2b-d5-22-B-status.png), verbatim: `Keywords only: no API key is set for the embedding model.` (LoreBook+ checked, Entries per message 3.)
- Send: `synthetic probe B thakgwikeshzor five six`, click 07:52:43.127Z (header read: LC E250 A0). Mock: 1 POST /v1/chat/completions (100,708 bytes, stream, messages 154, lbmarks 3); POST /v1/embeddings 0. Dialogs [].
- CDP capture 07:52:40Z on: ipc.localhost fetch only (POST 13, OPTIONS 3). No api.openai.com host and no embeddings path in the capture.
- Limit: Wi-Fi off, so a request to api.openai.com could not arrive anywhere; neither the CDP capture (native fetches opaque) nor the mock log observes the hosted address. This leg shows only that nothing reached 127.0.0.1:6312 and the status line text.

## Whole-run totals
- Mock request events: GET /__ping 1 (mine), POST /v1/chat/completions 4 (A0, A1a, A1b, B), POST /v1/embeddings 3 (all in A0).
- CDP net.jsonl: ipc.localhost fetch POST 283 / OPTIONS 81, tauri.localhost logos and two asset GETs; no other host.
- Temperature: 313 at start, 314 before A1a, 312 before B, 313 at end (tenths C); no thermal waits.
- net-status read at start, before A0, before A1a, before B, end: all `wifi_enabled=off associated=no validated=no`.

## Not run
- #1389 row 1 (real hosted key with provider network) and row 4 (PC only): not attempted, by design.

## Deviations / incidents
1. My first scripted attempts to open the sidebar found Sidebar button rect 0x0 / a zero-size reading, so openset.mjs returned `false` three times with no effect; a later check showed the composer Menu button (350,719) had matched my "rail Menu exists" test. No click landed anywhere; I opened the sidebar with a CDP mouse click at CSS (22,24) after elementFromPoint there returned the Sidebar button's own icon path.
2. `goto.mjs "LC E250 A0"` threw once ("rail icon not reachable") because it ran while the sidebar was open with a different state; re-run after screenshot succeeded. A `node click.mjs` on the embedding select before scrollIntoView reported ok:false and sent no input.
3. One end-cleanup command used a wrong relative path for a.ps1 (`..\a.ps1`), so the first `forward --remove` did not run; re-run with the absolute path rc 0.
4. No guard refusals (89/92/93/95/97), no PICK-LOCK, no stray input, no key-like value typed or printed.

## End state
- Killed only PIDs 24456 and 57044 (both checked as `node`, verified gone). `forward --remove tcp:6311` rc 0; `reverse --remove tcp:6312` rc 0. `reverse --list` empty. `forward --list`: only phone 1's line (`29f3cde9193f7ece tcp:6272 localabstract:webview_devtools_remote_4242`, not mine). net-status end `wifi_enabled=off associated=no validated=no`. Temperature 313.
- App in front on LC E250 A0 with the left sidebar open on Character > Lorebook > Character sub-tab (LB-0..LB-13 in order); settings panels closed (shot p2b-d5-27-final.png). Left behind: 4 user messages with mock replies (1 on LC Long5000 mem, 3 on LC E250 A0).

## Files
- Screenshots: p2b\shots\p2b-d5-01 ... 27 (read: 01, 02, 04, 05, 09, 10, 12, 13, 16, 17, 20b, 21, 22, 25, 27). Raw: p2b\p2b-d5\mock-requests.jsonl, arrivals.jsonl, net.jsonl, pids.txt, drv\*. Guard log p2b\run\adb-commands.log.

---
## d6-result.md

STATUS: DONE WITH OBSERVATIONS. 4 idle windows ran (180 s each), observations only, no pass/fail, nothing compared with other builds.

# p2b-d6: #1504 Note 9 idle row, phone 2 (SM-N960N, 2ac80128013f7ece)

## Method
- Copied drivers from dev-p2-1208\d5\drv (idle.mjs, settle.mjs, tally.mjs, setsw.mjs, goto.mjs, nav.mjs, observer.js, typ.mjs, click.mjs, xy.mjs, ev.mjs, openset.mjs, q.mjs) into p2b\p2b-d6\drv; cdp.mjs port 6311 and paths p2b-d6. Added post.mjs (reads shadowTally, shadowSlots count with shadowTripwire true, verdicts(), signalSlots; numeric/boolean fields only). Wrapper p2b-d6\a.ps1 (guard form, own ports 6311,6312).
- Start: net-status wifi_enabled=off associated=no validated=no; model SM-N960N; battery 313 (31.3 C); reverse --list empty; app already running pid 17827 (earlier: LC E250 A0 chat). `forward tcp:6311 localabstract:webview_devtools_remote_17827` rc 0; `reverse tcp:6312 tcp:6312` rc 0. Mock node pid 60208 (--port 6312 --reply-bytes 2000 --chunk-bytes 4 --chunk-delay-ms 2), /__ping ok.
- localStorage risu-measure-savepass: previous value null (key absent); set "on" via CDP, Page.reload (alive 3,138,212 ms before; dialogs []). Removed at the end; read back null.
- Settle rule: after goto, wait until no long task for 10 s (settle.mjs). Settle: w1 10,890 ms (16 long tasks seen before), w2 10,322 ms (39), w3 14,370 ms (15), w4 19,027 ms (18).
- Window 2 (send) used idle.mjs --send (one send via composer, wait for reply done, 5 s, then 180 s idle); sendWallMs 9,011. Mock log: 4 lines (ping GETs and one POST /v1/chat/completions seen in the listing).
- Endpoint redirect through the Settings UI (sidebar > Settings > Chat Bot / Other Bots; CDP click + Input.insertText; read back): chat URL http://127.0.0.1:6271/v1/chat/completions -> http://127.0.0.1:6312/v1/chat/completions (read back after reopening); Long Term Memory embedding URL http://127.0.0.1:6271/v1 -> http://127.0.0.1:6312/v1. Both set before window 2 (after window 1) and stayed on 6312 during windows 3 and 4. Restored at the end to 6271 values; both re-read after reopening panels: chat http://127.0.0.1:6271/v1/chat/completions, embedding http://127.0.0.1:6271/v1.
- Meter reading: idle.mjs resets the savePass/yield/commit meters at window start. The shadow tally and verdicts also appear reset at that point: PRE reads (before the window, cumulative since the last reset) were nonzero (e.g. w2 pre hits 11, slots 131) and POST reads are small, so the POST numbers below cover the window. Pre reads kept in out\idle\w*-pre-post.json.

## Windows (180 s each)
Battery temperature start/end (tenths of C from dumpsys battery, gate 34.0 C): all four windows 313 / 313 (31.3 C); no thermal waits.

| window | char | send | long tasks n | sum ms | max ms | long task list (s into window, ms) | savePasses | yield recs | commits | signal slots |
|---|---|---|---|---|---|---|---|---|---|---|
| w1 | LC E3000 A0 idle | no | 7 | 843 | 210 | (1.8,51) (6.2,135) (29.0,83) (62.1,80) (93.2,210) (124.3,79) (155.4,205) | 0 | 0 | 0 | 87 (idle.mjs poll); signalSlots() at end 88 |
| w2 | LC E0 after one send | yes (9,011 ms to reply done) | 5 | 786 | 220 | (0.9,53) (25.8,107) (32.2,210) (86.1,196) (148.2,220) | 1 | 1 | 0 | 87 / 87 |
| w3 | LC E3000 A0 idle | no | 4 | 672 | 220 | (20.5,220) (72.3,50) (103.3,200) (165.5,202) | 0 | 0 | 0 | 86 / 87 |
| w4 | LC Long5000 nomem idle | no | 7 | 1512 | 329 | (10.7,329) (15.2,192) (21.6,187) (71.3,201) (102.5,210) (133.7,200) (164.8,193) | 1 | 1 | 0 | 87 / 87 |

(signal slots: first number = idle.mjs netSlots read at window end; second = post.mjs read a few seconds later.)

Save pass / yield records:
- w2: savePass {kind tick, modules true, characters 1, ms 141.9, seq 13}; yield {kind tick, yields 2, maxSegmentMs 103.3, maxSegmentLabel a, planMs 144.5, buildMs 0}.
- w4: savePass {kind tick, modules true, characters 1, ms 378.5, seq 19}; yield {kind tick, yields 2, maxSegmentMs 325.8, maxSegmentLabel a, planMs 379.8, buildMs 0}.

## shadowTally at end of each window (POST)
| window | hits | misses | refused | clears | tripwire runs | disagreements | shadowSlots length | slots with shadowTripwire true |
|---|---|---|---|---|---|---|---|---|
| w1 | 6 | 0 | 0 | 0 | 0 | 0 | 88 | 0 |
| w2 | 6 | 1 | 0 | 0 | 0 | 0 | 87 | 0 |
| w3 | 7 | 0 | 0 | 0 | 0 | 0 | 87 | 0 |
| w4 | 6 | 0 | 0 | 0 | 0 | 0 | 87 | 0 |

## verdicts() at end of each window (POST)
| window | slots | outcomes (clean/dirty/unknown) | slotEnds nonzero | slotPassMs | decisionMs n / min / median / max | decisionMs > 100 |
|---|---|---|---|---|---|---|
| w1 | 88 | 6 / 0 / 0 | verdictClean 6, verdictSkipped 14, scanBackedOff 68 | [] | 88 / 24.8 / 54.1 / 268.8 | 132.4 133.9 152.9 172.0 259.2 268.8 |
| w2 | 87 | 7 / 0 / 0 | modulesDue 1, verdictClean 7, verdictSkipped 23, scanBackedOff 56 | [195.7] | 87 / 0.1 / 54.5 / 285.5 | 102.6 104.3 116.9 150.9 263.0 269.3 285.5 |
| w3 | 87 | 7 / 0 / 0 | verdictClean 7, verdictSkipped 17, scanBackedOff 63 | [] | 87 / 32.6 / 53.3 / 271.4 | 102.2 115.6 115.9 268.7 271.3 271.4 |
| w4 | 87 | 6 / 0 / 0 | modulesDue 1, verdictClean 6, verdictSkipped 17, scanBackedOff 63 | [431.4] | 87 / 0.3 / 54.5 / 278.4 | 252.4 259.6 263.6 266.9 270.7 278.4 |
The full decisionMs lists are in out\idle\w1-post-post.json ... w4-post-post.json (field vDecisionMs). Raw per-window files: out\idle\w1-E3000A0.json, w2-E0send.json, w3-E3000A0.json, w4-Long5000nomem.json.

## Screenshots
shots\p2b-d6-01-start.png (LC E250 A0 chat at start), -02-settings.png (LC E0 chat, sidebar not open after first openset attempt), -03.png (sidebar and rail open), -04.png (settings menu), -end.png (LC E3000 A0 chat, sidebar and settings closed).

## Deviations / incidents
1. openset.mjs returned ["sidebar:false","menu:false","settings:false"] (Sidebar button rect 0x0, as in p2b-d5); I opened the sidebar by CDP click at CSS (22,24) after elementFromPoint returned the Sidebar button's own path, then (30,24), then a hit-tested click on Settings. No stray input.
2. First cleanup call used the wrong pid index (read 54, no such process); the mock (pid 60208) was then killed by exact PID; port 6312 afterwards 0 connections.
3. No guard refusals, no PICK-LOCK, no dialogs, no key field touched.

## End state
- Killed only mock pid 60208. `forward --remove tcp:6311` and `reverse --remove tcp:6312` ran; `reverse --list` empty; `forward --list` empty (phone 1's tcp:6272 line seen at the start was not listed at the end; I did not touch it). net-status end wifi_enabled=off associated=no validated=no. Battery 313.
- localStorage risu-measure-savepass read back null; chat and embedding URLs restored (read back). Nothing left unrestored.
- App not relaunched or force-stopped; showing LC E3000 A0 chat, sidebar and settings closed. Left behind: one user message with mock reply on LC E0 (window 2).

---
## inv-cold.md (source investigation)

STATUS: ANSWERED. The 19-vs-3 difference is explained by persisted forage cache state, not by a code change in #1531/#1540/#1546/#1547.

# Summary
- The "mem" character is a HypaV3 character (808 summaries), not a lore or ChroMemory-fill case. Its send embeds every summary chunk through HypaProcesserEx.addText. Vectors already stored in the localforage store "hypaVector" are skipped; the rest are embedded in batches of 50 over HTTP.
- 19 calls / 793 inputs = about 790 document inputs in 16 calls of up to 50, plus 3 one-input query calls. Warm = 3 query calls only. (INFERRED arithmetic: 790/50 = 15.8, so 16 calls.)
- The cache is persistent (IndexedDB via localforage), written after each embed, and survives page reload and app restart. Phone 2 had its profile wiped and re-imported (d1 empty, d2 import) before d4, so d4 rep1 was the first-ever mem send on that profile. d7 (BASE) ran later and found the cache already filled.
- Code diff BASE ff22509a2 .. FIX a3ab3a1af in the paths on this send route: ZERO changes (VERIFIED, git diff --stat, below).

# Findings (paths under C:\Projects\RisuAI\.claude\worktrees\dev-p2b-1208\)

1. What the embedding calls of a mem send are (VERIFIED)
- src/ts/process/memory/hypav3.ts:1367-1384: the summaries not already selected are split into chunks, then `new HypaProcesserEx(db.hypaModel)` and `processor.addSummaryChunks(summaryChunks)`. A new processor is made on every send.
- hypav3.ts:1956-1963: addSummaryChunks calls `this.addText(texts)` for non-context models. The model in the run is `custom`, so this branch is taken.
- src/ts/process/memory/hypamemory.ts:184-225 (addText): for each text, `forage.getItem(text|model|suffix|recipeTag)`; hits are reused with alreadySaved=true; only the misses go to `embedDocuments(texts)` (line 210), then `forage.setItem` for each new vector (line 220).
- hypamemory.ts:68-91 plus src/ts/process/memory/embeddingBatch.ts:14-15: a remote model is chunked at 50 per HTTP request. That gives about 16 calls for about 790 misses. One input per call is a query: hypav3.ts:1400-1435 embeds one query per recent chat via `similaritySearchScoredEx` -> `getEmbeds(query)`, which is the 3 warm calls.
- Lore recall embedder: NOT involved here. The raw report says Long5000 mem shows "No lorebook" (Agents/Findings-2026-12-08-p2-raw.md:129), and with model `custom` loreEmbedder refuses (src/ts/process/memory/chroMemory/denseEmbedder.ts:90, remote-not-enabled). The lore fill also runs only at idle, never on the send path (loreVectorFill.ts:20-22).
- ChroMemory dense indexer / vector fill: NOT the source of 793 inputs. It embeds at most DENSE_BATCH=16 per call (chroMemory/dense.ts:15, denseIndexer.ts:144, loreVectorFill.ts:332) and only at 12 s idle with no chat in flight (dense.ts:13, denseIndexer.ts:169). 793 inputs in 19 calls does not fit 16 per call. The query side of ChroMemory (shadow.ts:450) is one input per call and could be one of the 3 queries (UNCERTAIN which; not needed for the conclusion).
- Which calls fill missing vectors: only addText's embedDocuments (hypamemory.ts:210). Lore fill and ChroMemory dense indexer fill their own stores, separate from this.

2. State that decides 790-input embedding, where it lives, restart survival
- Decider: per-text forage hit or miss in addText (hypamemory.ts:191-196). Cache key = text + '|' + model + ('-' + custom model name if set) + recipeCacheTag (hypamemory.ts:186-188). Changing the embedding model or custom model name or recipe misses all (INFERRED by reading the key; d6 leg B changed the model and restored it, which does not change the key).
- No in-memory cache or per-page memo carries over: `this.vectors` lives on the per-send processor instance (hypamemory.ts:50, hypav3.ts:1380). So the page reload in d4/d7 did not matter; only the persisted store matters.
- Storage: `localforage.createInstance(HYPA_VECTOR_STORE)` (hypamemory.ts:56), HYPA_VECTOR_STORE = { name: 'hypaVector' } (src/ts/drive/rtb/sideStoreConfig.ts:16). Registered as side store 'side.hypa-vector', kind forage (src/ts/drive/rtb/sideStores.ts:96). Default localforage driver, i.e. WebView IndexedDB (INFERRED: no custom driver set found; src/ts/bootstrap.ts only uses localforage to drop an unrelated DB). AGENTS.md says the removal of "OPFS and the IndexedDB byte store" concerns the app byte store, not this side store (INFERRED from reading; the forage side store is still wired).
- Survives: page reload, force-stop and relaunch, app update with data kept (INFERRED: WebView IndexedDB persists with app data). Lost by: pm clear, fresh install, profile wipe. A .bin import does not carry it (no hypaVector in .bin; INFERRED, not traced); .rtb includes 'side.hypa-vector' (sideStores.ts:96).
- Write timing: setItem per vector inside the same addText (hypamemory.ts:217-222), i.e. before the send's request. An interrupted first send keeps whatever it already wrote.

3. 19 vs 3: cache state or code change
- Code diff: `git diff --stat ff22509a2 a3ab3a1af -- src/ts/process/memory src/ts/process/index.svelte.ts src/ts/drive/rtb src/ts/storage/store` printed nothing (VERIFIED, command run). Every file the mem send uses (hypav3.ts, hypamemory.ts, embeddingBatch.ts, chroMemory/*) is unchanged. Changes in range that touch lore scan (lorebook.svelte.ts, loreScanText.ts) are irrelevant to a character with no lorebook.
- Run history on phone 2 (raw report): d1 profile EMPTY (raw:8, 27); d2 re-import of the fixture (raw:49); d3 no sends; d4 FIX first send of Long5000 mem = 19 calls / 793 inputs (raw:170); d6 (raw:270) 3 calls; d7 BASE (raw:356) 3 calls, "data kept". So d4 was the first mem send after the wipe and import (VERIFIED from the report text), and every later run found the forage warm.
- Corroboration: the phone 1 baseline in Agents/Findings-2026-12-07-bottleneck-hunt.md:137 also shows "19, 3, 3 embedding calls" on a build before these PRs, and the owed-rows d6 run shows 19/3/3 as its first send too (Findings-2026-12-08-owed-rows-raw.md:451, 492). Same 19/3/3 pattern on three different builds = a first-send-after-empty-cache effect.
- The d4-vs-d7 order issue the brief raises is therefore the whole explanation (INFERRED, strongly supported): the cold first-send cost and the BASE number are not comparable, because BASE ran with the cache FIX had filled. The thermal difference is a minor point.
- Not shown by source: whether FIX would also have made 3 calls if run second. By the zero-diff above it must (INFERRED).

4. True cold start (new process, persisted data kept) on current main
- Expected embedding HTTP calls: 3 (queries only), same as warm. Reasoning (INFERRED from source): every send already starts from an empty `this.vectors` (new processor, hypav3.ts:1380), so process start changes nothing except IndexedDB being cold in the WebView.
- A cold start still pays, on every send including warm ones, about 790 sequential `forage.getItem` reads (hypamemory.ts:190-196, awaited one by one) plus the O(n*m) `this.vectors` content scan (hypamemory.ts:198-205) and, in hypav3.ts:1965-1974, a `this.vectors.find` per chunk. This is the per-send cost behind the 2.7 s warm request on FIX; it was not measured for a force-stop cold start.
- If the forage is empty or the model/recipe/custom-model-name differs, the send blocks on embedding all missing chunks before the chat request (request 13.4 s in d4). No background or idle prefill exists for HypaV3 on this path (VERIFIED by the absence of any schedule call in hypav3.ts addSummaryChunks; the idle fillers are lore and ChroMemory only).

# Not verified / observation that would settle
- UNCERTAIN: no force-stop + relaunch Long5000 mem send was measured on either build. To settle: on phone 2 with the filled forage, `am force-stop` then launch, first send of Long5000 mem; expect 3 embedding calls and a request time near the warm 2.7 s (FIX). Alternative: clear only hypaVector (pm clear + import, as d1/d2) and send twice per build to get a cold/warm pair for both BASE and FIX.
- UNCERTAIN: the second path at hypav3.ts:617-660 (`processor.addTexts`, EmbeddingText) was only located, not read; it is another similarity route and not shown to run in this fixture.
- UNCERTAIN: whether the 3 warm calls are all HypaV3 queries or include one ChroMemory query (shadow.ts:450); 2038-byte body in raw:270 is the larger query input.

# Scratch artifacts
- None created besides this report.
