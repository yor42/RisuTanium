# Raw device results, owed-rows-1208 (2026-12-08)

Verbatim runner result files (observations only, no judging). Source folder %TEMP%\risu-b715\owed-1208. Scripts, frame JSON, traces and screenshots stay in scratch there.

---
## d1-result.md

STATUS: RAN ROW S12-B, 5 Expand all runs plus 5 Collapse all taps (observations only, no judging)

# d1 result, phone 2 (2ac80128013f7ece, SM-N960N read by getprop), 2026-12-08, row #1234 S12-B, NORMAL release build of origin/main 8288ec0e6 (pinned APK, installed by the orchestrator, not reinstalled by me)

## Summary
Five Expand all taps at 411 px (adb input tap through the guard), 112 collapsed plain cards, no override, no profile. Largest rAF gap per run: 74.3 / 76.7 / 94.9 / 92.2 / 76.7 ms; second largest 72.0 / 76.5 / 74.6 / 81.9 / 69.3 ms. All ten of those gaps are in the body or colour phase. Largest wave-phase gap in any run: 53.0 ms (run 5, the tap frame); wave maxima 34.2 / 49.7 / 49.7 / 41.0 / 53.0. No gap above 100 ms in any Expand run except none (max 94.9). Post-final gaps over 50 ms: one (run 3, 54.8 ms at 9114.5). Collapse all gaps (record only): 144.8 / 122.7 / 132.9 / 145.7 / 151.1 ms (tap frame).

## Start state
- net-status start: `wifi_enabled=off associated=no validated=no`. reverse --list: empty (exit 0). Battery start 31.9 C (dumpsys battery temperature 319). Model by `shell getprop ro.product.model`: SM-N960N. App not running at start (pidof empty); launched with `shell am start -n io.github.yor42.risutanium/.MainActivity` exit 0, pid 2529, socket by `shell 'cat /proc/net/unix | grep webview_devtools'` = @webview_devtools_remote_2529, `forward tcp:6311 localabstract:webview_devtools_remote_2529` exit 0. http://127.0.0.1:6311/json: exactly one page, http://tauri.localhost/ title RisuTanium. Viewport 411x773, DPR 2.625.
- Profile was NOT fresh: it showed an existing character "c471-png" with Chat 1 (screenshot shots\d1-01-start.png, Korean UI) and an existing preset "New Preset" (in use by chat). No first-run wizard. I did not use pm clear (not run); the existing data was left as is.
- Setup (all by DOM clicks over CDP, no input taps): menu button > Settings > Accessibility "스튜디오 (미리 보기)" was false, clicked its checkbox, read back true. Home > library-studio "스튜디오에서 열기" > Studio tree > Presets > 프리셋 관리 > "새 프리셋" (studio-preset-new) created a preset named "새 프리셋" (listed under "다른 프리셋 (1)"), tree row 고급 (Advanced) of that preset opened the advanced form. Name input set to P-E1234 via value setter plus input/change events (reads back P-E1234). Mistakes on the way: one DOM click opened the composer's "메뉴" popup (screenshot d1-02-menu.png) before I reached the sidebar; no data changed by it.
- Template count 13 initially; copy of grow-to-112.js (no ports in it): steps 99, done true, stopped null; by DOM 112 items, label "프롬프트 템플릿 (항목 112개)". Added cards arrived expanded (99 expanded, 99 textareas, 99 overlays); I collapsed them with 99 DOM clicks on `[data-part="studio-preset-template-item-toggle"][aria-expanded="true"]`; read back items 112, expanded 0, collapsed 112, textareas 0, overlays 0, label "모두 펼치기" (Expand all).
- Tap offset check: screenshot shots\d1-04-before-run.png shows the Expand all button spanning about y=1021 to 1136 device px; CSS rect top 364.88 x 2.625 = 957.8, +63 = 1020.8, matches the 63 px offset. Expand all tap (823,1079), Collapse all tap (844,1079); every tap flipped the label.
- Sampler: copy of the s2a sampler (window.__s2): per rAF frame [performance.now(), expandedCount, textareaCount, overlayCount] from three querySelectorAll inside `[data-part="studio-preset-template-list"]`; expanded selector `[data-part="studio-preset-template-item-toggle"][aria-expanded="true"]`, `textarea`, `[data-part="studio-lt-overlay"]`; PerformanceObserver longtask (supported true); capture-phase pointerdown listener. Offsets are relative to the first pointerdown after arm. CDP poll every ~700 ms; quiet rule: all three counts unchanged for at least 10000 ms (settled=True in all ten runs). No LoAF.
- Phase definitions used (as in the P4-0 analyze.mjs, PLAN-4 section d): wave = offsets up to the last change of expandedCount; body = up to the last textarea-count change; colour = up to the last overlay-count change; post-final = after the last count change. For the Collapse all taps the counts fall to 0 within the first ~150 ms so nearly everything after is post-final; the phase labels there are mechanical.

## Row S12-B, 411 px, no override, one tap on Expand all per run
Battery before each run (dumpsys battery temperature, 0.1 C units): run 1 32.1 C (321), run 2 32.2 (322), run 3 32.2 (322), run 4 32.3 (323), run 5 32.4 (324). Never reached 38.0.

| run | largest gap ms @offset (phase) | second gap ms @offset (phase) | first longtask [start, dur] | tap to expandedCount 112 | tap to last body (last textarea change) | tap to last overlay (last overlay change) | list height before / after | scrollH before / after |
|---|---|---|---|---|---|---|---|---|
| 1 | 74.3 @635.4 (body) | 72.0 @333.2 (body) | [6.1, 54] | 156.4 ms | 3948.3 ms | 6445.1 ms | 7778.7 / 64835.2 | 2824 / 2824 |
| 2 | 76.7 @3700.8 (body) | 76.5 @4138.3 (colour) | [1576.2, 61] | 188.2 ms | 3797.6 ms | 6151.6 ms | 7778.7 / 64835.2 | 2824 / 2824 |
| 3 | 94.9 @714.6 (body) | 74.6 @3347.9 (body) | [5.3, 57] | 215.3 ms | 3753.2 ms | 6051.7 ms | 7778.7 / 64835.2 | 2824 / 2824 |
| 4 | 92.2 @897.6 (body) | 81.9 @2562.3 (body) | [195.2, 58] | 162.8 ms | 3834.5 ms | 6122.4 ms | 7778.7 / 64835.2 | 2824 / 2824 |
| 5 | 76.7 @3398.1 (body) | 69.3 @3274.1 (body) | [269.5, 56] | 187.2 ms | 3433.1 ms | 5720.9 ms | 7778.7 / 64835.2 | 2824 / 2824 |

Offset in a gap is the timestamp of the frame that ended the gap, relative to the pointerdown. Section height 242.3 before and after in all five. Label before "모두 펼치기", after "모두 접기". Frames per run 860 / 870 / 867 / 886 / 889 (last frame offsets 16544.6 / 16556.3 / 16486.9 / 16794.4 / 16501.6 ms). Final counts [expanded, textareas, overlays] = [112, 107, 107] in all five (107 textareas for 112 items, same as the S2A record). Max counts equal final counts. Final state read after each run by DOM: items 112, expanded 112, collapsed 0, textareas 107, overlays 107.

Largest wave-phase gap per run (frames from arm to the last expandedCount change, pre-tap idle frames included): run 1 34.2, run 2 49.7, run 3 49.7, run 4 41.0, run 5 53.0 ms. Run 5's 53.0 ms is the tap frame (wave, offset 44.3, start -8.7), the only wave-phase gap over 50 ms in the five Expand runs.

Gaps over 50 ms ([gap ms @offset, phase]):
- run 1 (10): [72.0 @333.2 body] [74.3 @635.4 body] [54.5 @735.9 body] [61.7 @3484.7 body] [60.7 @3589.8 body] [52.8 @4447.6 colour] [51.5 @4535.1 colour] [57.0 @4881.9 colour] [68.5 @6278.1 colour] [50.6 @6397.6 colour]. Longtasks (6): [6.1,54] [561,72] [681.2,54] [3422.7,50] [3528.9,60] [6209.4,63].
- run 2 (11): [72.3 @1649.1 body] [53.0 @1702.1 body] [56.9 @1796.5 body] [51.8 @1848.3 body] [63.5 @2482.6 body] [76.7 @3700.8 body] [61.8 @3762.6 body] [76.5 @4138.3 colour] [64.1 @4202.4 colour] [54.9 @4475.6 colour] [52.4 @4970.5 colour]. Longtasks (5): [1576.2,61] [1739.4,54] [3623.8,67] [3700.6,61] [4419.9,55].
- run 3 (11): [94.9 @714.6 body] [52.9 @1884.1 body] [51.0 @2026.2 body] [56.7 @2336.5 body] [56.4 @2436.8 body] [74.6 @3347.9 body] [56.2 @3404.1 body] [68.3 @3472.4 body] [56.4 @4073.3 colour] [60.0 @4133.3 colour] [54.8 @9114.5 post-final]. Longtasks (7): [5.3,57] [619.5,84] [1831.1,52] [2279.7,52] [2380.2,56] [3273.2,74] [3403.9,59].
- run 4 (14): [59.0 @254.4 body] [92.2 @897.6 body] [51.4 @1864.1 body] [50.7 @1957.9 body] [50.7 @2049.4 body] [81.9 @2562.3 body] [57.0 @2845.3 body] [50.1 @3134.1 body] [57.2 @3191.3 body] [59.1 @3283.9 body] [55.1 @3381.4 body] [65.5 @3607.3 body] [79.7 @3734.8 body] [60.1 @5907.2 colour]. Longtasks (8): [195.2,58] [805.3,79] [1907.1,50] [2479.6,61] [2788.1,51] [3224.6,58] [3541.6,64] [5846.3,51].
- run 5 (7): [53.0 @44.3 wave] [59.2 @328.9 body] [65.4 @834.3 body] [52.4 @1726.3 body] [69.3 @3274.1 body] [76.7 @3398.1 body] [54.6 @4919.5 colour]. Longtasks (5): [269.5,56] [768.7,54] [1673.7,52] [3204.6,54] [3321.1,68].
Gaps over 100 ms in the five Expand runs: none. Gaps over 50 ms in the post-final phase: one (run 3, above).

## Collapse all (taps at 844,1079), each sampled the same way, record only
| after | largest gap @offset (phase) | second @offset (phase) | longtask [start,dur] | list height | counts after |
|---|---|---|---|---|---|
| collapse1 (after run 1) | 144.8 @136.4 (wave; gap began at -8.4) | 42.9 @855.2 | [3.4, 132] | 64835.2 -> 7778.7 | [0,0,0] |
| collapse2 (after run 2) | 122.7 @117.9 (wave; began -4.8) | 52.3 @8650.2 (post-final) | [3.1, 114] | 64835.2 -> 7778.7 | [0,0,0] |
| collapse3 (after run 3) | 132.9 @123.0 (wave; began -9.9) | 86.7 @-90.5 (before the tap, idle frame) | [3.3, 119] | 64835.2 -> 7778.7 | [0,0,0] |
| collapse4 (after run 4) | 206.0 @10754.4 (post-final; began 10548.4; longtask [10544.5, 208]) | 145.7 @147.0 (wave; began 1.3; the tap frame) | [4.6, 142] | 64835.2 -> 7778.7 | [0,0,0] |
| collapse5 (extra, after run 5, to leave the form collapsed) | 151.1 @137.8 (wave; began -13.3) | 45.5 @869.7 (post-final) | see collapse5-frames.json | 64835.2 -> 7778.7 | [0,0,0] |
The tap-frame Collapse all gap (the one beginning at about the pointerdown): 144.8 / 122.7 / 132.9 / 145.7 / 151.1 ms. Collapse4 also holds a 206.0 ms gap at 10548.4..10754.4, long after all counts reached 0 (CDP polls were running; not investigated).

## Bar context (not judged)
Per the brief: largest <= 120 ms and no second gap > 100 ms is the bar; the orchestrator judges rule R. Observed numbers only: Expand largest 74.3 to 94.9 ms, second 69.3 to 81.9 ms, wave-phase maximum 53.0 ms. PR A baseline numbers quoted in the brief (157.8 / 358.8 / 77.8 ms) are not from this run.

## Files (all under C:\Users\yor42\AppData\Local\Temp\risu-b715\owed-1208\d1)
run1..run5-frames.json and collapse1..collapse5-frames.json: each has `frames` = compact list [t_offset_from_tap, gap, expandedCount, textareaCount, overlayCount] (field `framesNote`), plus gapsOver50 with phases, longtasks, phases, formBefore/formAfter; run1..5-raw.json and collapse1..5-raw.json are the raw sampler dumps. Scripts: sampler.js arm2.js read2.js dump2.js locate.js analyze.mjs run-one.ps1 go.ps1 collapse-dom.js state.js grow-to-112.js add-one.js. Screenshots in ...\owed-1208\shots: d1-01-start.png, d1-02-menu.png, d1-03-after.png, d1-04-before-run.png, d1-05-end.png. Guard log: ...\owed-1208\run\adb-commands.log.

## End state
- Battery 32.6 C at end (326); max read in the run 32.6 C, start 31.9 C; between runs 32.1 to 32.4 C (read in each run's before line).
- `forward --remove tcp:6311` exit 0; `forward --list` empty (exit 0); `reverse --list` empty (exit 0; none added by me). net-status at end: `wifi_enabled=off associated=no validated=no`.
- No processes of mine were started in the background (all node calls foreground); pids.txt not needed. Guard log was grepped for exit codes 80 to 99: none matched (a Select-String on 'exit=(8[0-9]|9[0-9])' printed nothing).
- App is showing the Studio form of preset P-E1234 > Advanced, scrolled to the prompt template, all 112 cards collapsed, window 411x773 at DPR 2.625, no override used.
- Changes left as is: Studio (preview) switch ON; a second preset renamed P-E1234 with 112 plain template items (earlier "New Preset" and character c471-png untouched). No pm clear, no reinstall.
- Not run: 360 px override, profile run, LoAF.
- Deviations: none in guard forms. One DOM-click slip opened the composer menu popup (closed again); no state change.

---
## d2-result.md

# d2 result (owed1208-d2): #1389 device rows 2 and 3, Lore Plus hosted-embedding flip

Status: rows 2 and 3 both ran to the end; settings restored. Observations only, no judgments.

## Summary
- Device: Note 9 phone 2 (serial 2ac80128013f7ece), app io.github.yor42.risutanium, the pre-installed release build (no reinstall). UI language Korean.
- Row 2 (custom-URL model http://127.0.0.1:6313/v1, no key): status line in classic lore settings and in Studio lore settings = "키워드만 사용: 사용자 지정 임베딩 모델은 의미 매칭을 지원하지 않습니다." (equals ko.ts loreStatusCustomModel; en.ts equivalent "Keywords only: custom embedding models aren't supported for matching by meaning."). One send done.
- Row 3 (openai3small, key field empty, "키 없음" shown, password field length 0): status line in classic and Studio = "키워드만 사용: 임베딩 모델의 API 키가 설정되지 않았습니다." (equals ko.ts loreStatusNoKey; en.ts "Keywords only: no API key is set for the embedding model."). One send done.
- Network.requestWillBeSent capture (CDP, method+host+path only) across the whole run: no request to any embeddings path, to 127.0.0.1:6313, to api.openai.com, api.voyageai.com or any external host. Caveat in Evidence/Limits: the capture sees only WebView-level requests; Tauri IPC calls show as ipc.localhost, and the chat send error shows a native-side DNS failure that the capture cannot attribute.
- Console/Log: no console error mentioning an embedding attempt was captured.
- Incident (minor, own): one `input tap 896 -889` (negative y, off-screen) was sent from a locate computed while the sidebar was scrolled; screenshot after showed no visible effect (see Row log step 24). No other deviations.
- Temperatures (dumpsys battery, tenths of C): start 327, after row 2 send 331, end 333 (all below 38.0 C).

## Start checks
- net-status (start): `wifi_enabled=off associated=no validated=no`, exit 0.
- reverse --list (start): empty output, exit 0. forward --list (start): empty, exit 0.
- pm list packages -3 contains io.github.yor42.risutanium (app present).
- `shell am start -n io.github.yor42.risutanium/.MainActivity`: "Activity not started, intent has been delivered to currently running top-most instance."
- pidof: 2529. unix socket list: `@webview_devtools_remote_2529`. `forward tcp:6313 localabstract:webview_devtools_remote_2529` exit 0 (printed 6313). /json: exactly one page, `http://tauri.localhost/`.
- Network capture: `node d2\netcap.mjs 6313 d2\net.jsonl 3000` (PID 67088, in d2\pids.txt), started right after the forward; attached via Network.enable + Runtime.enable + Log.enable. Raw log: C:\Users\yor42\AppData\Local\Temp\risu-b715\owed-1208\d2\net.jsonl.
- Starting state in the app: Studio preset editor (P-E1234) was in front (d2-01-start.png, d2-02-top.png). I navigated out via the Studio back arrow (adb input tap) to Home.

## Settings: previous value, changed value, restored value
| Setting (UI path) | Previous | During | Restored |
|---|---|---|---|
| Embedding model (Settings > 기타 봇 > 장기기억 > 임베딩, select value read read-only via evaluate) | multiE5Small ("Multilingual E5 Small (CPU)") | custom, then openai3small | multiE5Small (select value read: `["none","multiE5Small"]`) |
| Custom URL field (same page, shown when custom) | empty | http://127.0.0.1:6313/v1 | emptied through the UI (field value read: "") |
| Custom request-model field | empty | untouched | empty |
| Settings > 고급 설정 > "실험적 요소 보이기" (db.useExperimental) | off | on | off (read: false) |
| Character c471-png lorebook > 설정 > "로어북+" (Lore Plus) | off | on | off (read: false); "글로벌 설정 사용" left checked as found |
| "메시지당 항목 수" | untouched (shows 3 as default) | - | - |
Not restored / left behind (synthetic data I created, not settings):
- 3 lore entries on c471-png: "New Lore 1" key `dragon`, text "A synthetic dragon lives in the hills"; "New Lore 2" key `castle`, text "A synthetic castle stands on the cliff"; "New Lore 3" key `river`, text "A synthetic river flows past the village". Kept (not deleted), visible in the classic sidebar and in Studio (항목 3개).
- 2 chat messages in c471-png Chat 1 from me: "tell me about the dragon" and "tell me about the castle" (user messages; no bot reply because the send failed).
- Phone clock icons: a location pin icon appeared briefly in the status bar at 3:53 (d2-19-lore-settings.png) and was gone at the next screenshot; not caused by a tap of mine on any tile; no action taken.
- No API key typed anywhere. No key-like field value printed (password field only inspected for `.length`).

## ROW 2: custom-URL model
Preconditions set through UI (screenshots d2-09..d2-11, d2-12..d2-14):
1. Settings > 기타 봇 > 장기기억: select open (d2-09-select-open.png): selected radio was Multilingual E5 Small (CPU); option list included GPU entries (WebView has navigator.gpu) then CPU entries, OpenAI 3 small/large/Ada, Voyage Context 3, 사용자 지정 (OpenAI 호환).
2. Tapped 사용자 지정 (OpenAI 호환) -> select value `custom`; URL empty, key "키 없음" (d2-10-custom-selected.png).
3. Tapped URL field, `input text http://127.0.0.1:6313/v1` -> field value read back `http://127.0.0.1:6313/v1` (d2-11-url-typed.png). Keyboard closed with keyevent 4 (once).
4. Settings > 고급 설정: "실험적 요소 보이기" was unchecked; tapped label (121,1078) -> checked (read true). (d2-13-adv-before.png shows it before the tap.)
5. Opened c471-png chat > sidebar > 캐릭터 tab > 로어북 icon > 설정: "글로벌 설정 사용" checked, "로어북+" unchecked; tapped (257,911) -> checked; "메시지당 항목 수" 3 appeared with the status line below.

Status line, classic (d2-20-row2-status-classic.png), text read via DOM: `키워드만 사용: 사용자 지정 임베딩 모델은 의미 매칭을 지원하지 않습니다.`
Status line, Studio lore settings (Studio navigator > 로어북 row > "로어북 설정" toggle; d2-33-row2-status-studio.png), text read via DOM: identical string. Studio panel shows "로어북+" checked, "메시지당 항목 수" 3, "앱 설정 사용 중: 검색 깊이 5, 최대 토큰 8000".

Lore entries added through the sidebar (+ button; keyword field and prompt field by adb input text): screenshots d2-21..d2-23, d2-24. One keyword entry attempt first put the keyword text and prompt text both into the key field (second tap landed in the same field); I cleared the field with `input keyevent 123` plus 50x `67` and retyped; final read values per entry as listed above.

Send (one message): `tell me about the dragon` typed in the chat box, send button tapped at (868,1148) (d2-27-before-send.png shows text and keyboard). Net log lines before send: 31.
Result after 12 s (d2-28-after-send-row2.png): error dialog "c471-png: Chat 1 / "Error: error sending request: client error (Connect): dns error: failed to lookup address information: No address associated with hostname"". I dismissed it with the 확인 button (d2-29-after-dismiss.png shows user message "tell me about the dragon", no bot reply).
Network capture lines after the send (all, with times UTC): GET tauri.localhost /logo_256.png, /logo_32.png, /logo_16.png (x2 sets), GET tauri.localhost /assets/send-BJ8BjyPS.mp3 (Fetch), GET tauri.localhost /assets/error-DnzrVaqk.mp3 (Fetch). Nothing else.
- Requests to an embeddings path: none recorded. To 127.0.0.1:6313: none recorded. To any external host: none recorded.
- Console error text mentioning an embedding attempt: none captured. Log entries captured (level error, at attach): `net::ERR_INTERNET_DISCONNECTED` for /api/v1/models and /BerriAI/litellm/main/model_prices_and_context_window.json (both before any row action, backlog from app start).
- One unattributed pair recorded earlier at 18:52:46 UTC (before any send, while I was in the Settings > 고급 설정 page): OPTIONS then POST `ipc.localhost /plugin%3A__TAURI_CHANNEL__%7Cfetch` (Tauri IPC fetch; target URL not visible in the capture). I did not identify the caller.

## ROW 3: hosted model, no key
Precondition check: Settings > 기타 봇 > 장기기억 with the embedding select on openai3small shows "OpenAI API 키", "키 없음" label, empty key field (password input value length 0), "아직 연결이 없어요" (no connection) (d2-38-openai-selected.png). No key present, so the row ran.
Steps: embedding select opened (d2-37-select-open2.png, custom was selected), tapped OpenAI text-embedding-3-small -> select value `openai3small`; closed settings (2x X) to the character sidebar; opened lorebook > 설정 (Lore Plus still on, experimental still on).

Status line, classic (d2-40-row3-status-classic.png), text read via DOM: `키워드만 사용: 임베딩 모델의 API 키가 설정되지 않았습니다.`
Status line, Studio lore settings (d2-42-row3-status-studio.png), text read via DOM: identical string. No privacy/provider line ("{provider}(으)로 전송됩니다") was present in either place (the only matching text read was the status line).

Send (one message): `tell me about the castle`, send button at (868,1148). Net log lines before send: 43.
Result after 12 s (d2-41-after-send-row3.png): same error dialog text as row 2 ("client error (Connect): dns error: failed to lookup address information: No address associated with hostname"); dismissed with 확인.
Network capture lines after the send: only GET tauri.localhost /logo_256.png, /logo_32.png, /logo_16.png (two sets). Nothing else.
- Request to api.openai.com: none recorded. To api.voyageai.com: none recorded. To any external host: none recorded. To an embeddings path: none recorded.
- Console error text mentioning an embedding attempt: none captured.

## Whole-run capture totals (net.jsonl, `ev":"req"` only, grouped host+path)
2x data: (no path), 2x ipc.localhost /plugin%3A__TAURI_CHANNEL__%7Cfetch (one OPTIONS, one POST), 1x tauri.localhost each of /assets/error-DnzrVaqk.mp3, /assets/file-text-CFLpOrDK.js, /assets/loreListOps-BodaTNEZ.js, /assets/privateNetworkConsent-XJtl83LN.js, /assets/send-BJ8BjyPS.mp3, /assets/StudioLorePane-BOWJIOmz.js, /assets/studioStoreWorker-DFgmimr7.js, 14x each of /logo_16.png, /logo_256.png, /logo_32.png. No other host appears.

## Evidence limits (stated, not interpreted)
- The capture is Chromium Network domain only. Requests issued from the Tauri native side (the chat send failed with a native `client error (Connect): dns error` message) do not show in requestWillBeSent, and ipc.localhost calls hide their target URL, so a native-side embeddings call, if one existed, would not appear in this capture. I have no observation either way for that path.
- The adb forward listens only on the host (6313); nothing listens on the phone's 127.0.0.1:6313 and nothing listened on host 6313 either, so no connection to it could have been served.
- Status lines were read in Korean; the English strings in en.ts were read from the repo copy, and the DOM text equals the ko.ts strings loreStatusCustomModel / loreStatusNoKey verbatim.
- I did not test any local model, model order, or the status-line change after a trace-bearing send; only the two refused-settings cases.

## Row log (commands, abbreviated; every adb call used the guard form from the brief)
Guard prefix G = `node C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs --serial 2ac80128013f7ece --log C:\Users\yor42\AppData\Local\Temp\risu-b715\owed-1208\run\adb-commands.log --own-ports 6313,6314 --own-package io.github.yor42.risutanium [--out <png>] -- <args>`.
- Screenshots via `G --out <png> -- exec-out screencap -p`; all exit 0 (a first attempt with `--out` after `--` exited 2 with the guard's usage message and was redone correctly).
- Taps/swipes/keys via `G -- shell input tap|swipe|text|keyevent ...`; every one exit 0. No exit 89/92/93/95/97/PICK-LOCK occurred. Tap offset method used: device_x = css_x*2.625, device_y = css_y*2.625+63 (measured against the first element; taps landed on the targets in the screenshots).
- Step 24 (off-target): I computed the sidebar close button while the sidebar was scrolled (css y=-339), the tap went to (896,-889); exit 0, screenshot d2-24-chat.png showed the same sidebar; I then swiped the sidebar back to top and tapped close at (896,150) after a fresh locate (css 341.5,33).
- `adb input keyevent 4` (Back) used 5 times only to close the soft keyboard (checked via screenshots that the keyboard was open); never with a native picker.
- End: `forward --remove tcp:6313` exit 0.

## End state
- Killed only PID 67088 (netcap) from d2\pids.txt.
- `forward --remove tcp:6313`: exit 0. `reverse --list`: empty, exit 0. `forward --list`: empty, exit 0.
- net-status (end): `wifi_enabled=off associated=no validated=no`, exit 0. (Reads: start identical.)
- Battery temperature at end: 333 (33.3 C). No cool-down needed.
- App is in front, showing the c471-png chat with the left sidebar open on the lorebook list (캐릭터 sub-tab) with New Lore 1, 2, 3 (d2-48-end-state.png). Settings pages closed. The WebView devtools socket is still present (app running); no forward points at it.
- Settings I could not restore: none (all five settings in the table are restored; lore entries and two chat messages remain as synthetic leftovers listed above).

## Files
- Screenshots (all prefixed d2-): C:\Users\yor42\AppData\Local\Temp\risu-b715\owed-1208\shots\d2-01-start.png ... d2-48-end-state.png (key ones: d2-20-row2-status-classic, d2-33-row2-status-studio, d2-28-after-send-row2, d2-38-openai-selected, d2-40-row3-status-classic, d2-42-row3-status-studio, d2-41-after-send-row3).
- Network capture raw: C:\Users\yor42\AppData\Local\Temp\risu-b715\owed-1208\d2\net.jsonl; script d2\netcap.mjs; PIDs d2\pids.txt.
- Guard log: C:\Users\yor42\AppData\Local\Temp\risu-b715\owed-1208\run\adb-commands.log.

---
## d3-result.md

STATUS: DONE (warm-up w0 plus 5 measured flows r1..r5, all four windows E/A/U/N, CDP Tracing). Observations only; no pass/fail judgment.

# d3: #1480 owed row, #301 click windows on Note 9 phone 2, release NORMAL build of main (contains #1495)

## Summary
- Longest main-thread RunTask per window, medians over r1..r5 (min-max): E 132.3 (129.0-140.8), A 122.7 (107.8-138.0), U 148.5 (137.4-282.5), N 163.5 (145.4-187.2) ms.
- One task >= 200 ms among r1..r5: r1 window U, 282.5 ms at 5757 ms after the Update-all mark, RunMicrotasks 281.8 ms, GC 0 ms. Same window also held a 244.4 ms RunMicrotasks task at 5415 ms (GC 16 ms). r2..r5 U longest 137.4-149.3 ms. Warm-up w0: U 156.4, N 155.6, E 130.5, A 167.0; no task >= 200 ms.
- Update all click task (EventDispatch click) in r1 U: 139.7 ms at 87 ms (FunctionCall Dt 76.1 ms). Undo all click tasks: r1..r5 N windows longest at click 145.4-187.2 (r2 187.2, r4 186.4) except where noted in table; none >= 200.
- Phone cool: battery 33.4-33.5 C, CPU 35.3-36.3 C before each flow, level 100, USB powered, status 5. No thermal wait needed (threshold 34.0 not reached).
- Baseline given in brief (phone 1, pre-#1495) for reference only: U 190.4, N 197.3, E 164.5, A 163.3. Different device (phone 2), so not a like-for-like pairing; no comparison drawn.

## Device and artifacts
- Phone 2 serial 2ac80128013f7ece. Identified by serial in the brief and by the guard (Note 9 profile). APK was already installed by the orchestrator; I did not reinstall. Package listed by `shell pm list packages -3` (package:io.github.yor42.risutanium).
- Fixture sha256 read back by import.mjs: e039e8c958865f52585f26486b8c32c81629d1193997a053412b1fafec15dd35, 641978 bytes (matches).
- Page after launch: one page, http://tauri.localhost/ title RisuTanium. WebView socket webview_devtools_remote_2868, forward tcp:6315. Pid 2868 before and after all flows (no re-forward).
- Language of the UI: English (fresh profile). Dialog labels read from the screen.
- Scripts: C:\Users\yor42\AppData\Local\Temp\risu-b715\owed-1208\d3\ (lib.mjs, import.mjs, ex.mjs, flow.mjs, runflow.ps1, all.ps1, summ.mjs, q.mjs, q2.mjs; adapted from n9\run2: port 6315, paths, English labels, screenshots to shots\d3-*.png). Traces: d3\{w0,r1..r5}-{E,A,U,N}.json.gz. Tables: d3\tables.md. Per-flow console: d3\*-console.txt, d3\*-notes.json. Thermal: d3\phone-state.txt. Log: run\adb-commands.log.
- Screenshots (shots\): d3-post-import.png, d3-acc.png, d3-studio-on.png, d3-studio-open.png, d3-setup-setup.png, d3-{w0,r1..r5}-{E,A,U,N}.png. Read: post-import, studio-open, setup-setup, r1-U, r5-N. The others were not individually read.

## Setup commands and results
1. `net-status` -> `wifi_enabled=off associated=no validated=no` (start, before pm clear, before launch, end).
2. `adbg ... -- reverse --list` rc 0 empty; `forward --list` rc 0 empty; `shell dumpsys battery` temp 334 (33.4 C), level 100, USB powered; `shell pm list packages -3` showed io.github.yor42.risutanium.
3. `adbg ... -- shell pm clear io.github.yor42.risutanium` -> Success (the single allowed use).
4. `shell am start -n io.github.yor42.risutanium/.MainActivity` rc 0; `shell pidof io.github.yor42.risutanium` -> 2868; `shell "cat /proc/net/unix | grep webview_devtools"` -> @webview_devtools_remote_2868; `forward tcp:6315 localabstract:webview_devtools_remote_2868` -> 6315, rc 0. /json: exactly one page.
5. Import (CDP only, no picker): import.mjs with Page.setInterceptFileChooserDialog enabled; DOM-located button "Restore a backup". Dialog 1 read: "Confirm / Load this backup? All current data will be lost." (NO, YES); answered YES. Dialog 2 read: "Confirm / Are you sure? All current data will be lost." answered YES. Page.fileChooserOpened (mode selectSingle, backendNodeId 10); File set on the input via DOM.resolveNode and Runtime.callFunctionOn, input/change dispatched. No native picker opened. Attempts before success: run 1 and 2 of import.mjs stopped with "NO CHOOSER" because my label edits were wrong (first the click on "Restore a backup" failed because an OK notice was in front, then the button text was "YES" not "Yes"/"예", then the second dialog text was not matched). Each of those runs left the confirm open; the third run answered the open second confirm and the chooser arrived. The first confirm had been answered YES during run 2.
6. After import the app reloaded into the library: "Characters (1)", "S3d4 Large Synthetic", a notice (memory/archive explanation) with OK; dismissed by DOM click. Interception was disabled by ex.mjs at its start (setInterceptFileChooserDialog enabled false) at the first ex.mjs call.
7. Settings > Accessibility > "Studio (preview)" checkbox set by CDP mouse click at the located centre (before: false; after: true; localStorage risuStudio.enabled read back "1"). No other setting touched.
8. Home > "Open in Studio: S3d4 Large Synthetic" > Studio switcher > Toggle definitions > Mood > Advanced; field read "mood" before w0.

## Flow as run (as n9 run2)
flow.mjs per label: CDP DOM click at field, caret at end, wait 1.5 s; Tracing (devtools.timeline, disabled-by-default-devtools.timeline, v8.execute, blink.user_timing, toplevel); E: Input.insertText "2", then 36 s; A: DOM click "Back to the list", uses panel painted, 6 s; U: DOM click on Update all at the located centre, wait for result element, paint, 6 s; N: DOM click on Undo all, wait for result removal, paint, 36 s. Viewport the phone's own. Per flow about 96 s; started 04:06 local, last done 04:15:39.
- Undo all does not restore the key: key before w0 "mood", after each flow +1 "2" (w0 mood2, r1 mood22, ... r5 mood222222). Between flows I did nothing; each flow re-entered the field from its current value. Same behavior as the earlier run.
- The uses panel on U screenshots read "Updated 199 uses" with Undo all (r1-U read); after N the list screen showed the key mood222222 (r5-N read).
- Thermal check before each flow ran inside runflow.ps1 (wait loop while battery >= 34.0 C; never entered). Battery x0.1C: w0 334, r1 334, r2 334, r3 335, r4 335, r5 335; CPU 35.3-36.3 C.

## Tables (main-thread RunTask >= 14 ms; times relative to the first user_timing mark of the window; from d3\tables.md via summ.mjs/analyze301.mjs)
| rep | win | longest ms @t | sum 0-8 s ms | n>=50 (window) |
|---|---|---|---|---|
| w0 | E | 130.5 @18.51s | 571.2 | 11 |
| w0 | A | 167.0 @0.23s | 292.1 | 2 |
| w0 | U | 156.4 @0.10s | 1261.6 | 10 |
| w0 | N | 155.6 @0.08s | 593.1 | 10 |
| r1 | E | 129.0 @0.71s | 507.2 | 10 |
| r1 | A | 124.6 @0.13s | 191.2 | 1 |
| r1 | U | 282.5 @5.76s | 1717.1 | 12 |
| r1 | N | 155.7 @0.09s | 612.2 | 9 |
| r2 | E | 132.3 @18.35s | 575.9 | 11 |
| r2 | A | 107.8 @0.13s | 210.8 | 2 |
| r2 | U | 148.5 @0.08s | 1370.2 | 10 |
| r2 | N | 187.2 @0.06s | 620.4 | 10 |
| r3 | E | 137.4 @16.71s | 479.3 | 7 |
| r3 | A | 122.7 @0.20s | 181.0 | 1 |
| r3 | U | 148.3 @0.08s | 1286.1 | 10 |
| r3 | N | 145.4 @0.06s | 582.3 | 9 |
| r4 | E | 140.8 @17.03s | 484.9 | 9 |
| r4 | A | 110.7 @0.20s | 185.0 | 1 |
| r4 | U | 149.3 @0.09s | 1358.2 | 10 |
| r4 | N | 186.4 @0.09s | 633.7 | 11 |
| r5 | E | 131.3 @16.72s | 551.2 | 10 |
| r5 | A | 138.0 @0.13s | 208.7 | 2 |
| r5 | U | 137.4 @0.08s | 1379.2 | 11 |
| r5 | N | 163.5 @0.09s | 625.4 | 12 |

Medians over r1..r5 (warm-up excluded): longest E 132.3 (129.0-140.8), A 122.7 (107.8-138.0), U 148.5 (137.4-282.5), N 163.5 (145.4-187.2); 0-8 s sum E 507 (479-576), A 191 (181-211), U 1370 (1286-1717), N 620 (582-634); n>=50 E 10, A 1, U 10, N 10.

Tasks >= 200 ms: r1 U 282.5 ms @5757 ms (RunMicrotasks 281.8, GC 0, layout 0, paint 0). Tasks >= 100 ms in r1 U (analyze301 with threshold 100): 139.7 @87 ms (EventDispatch click 123.6; FunctionCall Dt 76.1), 128.6 @1727 ms (RunMicrotasks 126.3), 244.4 @5415 ms (RunMicrotasks 243.6, GC 16), 282.5 @5757 ms. I did not look further into what ran inside the RunMicrotasks tasks. No profiler flow (skipped per brief).
Late groups (tasks >= 14 ms after 8 s, see tables.md): E groups at about 14-17 s and 16-19 s, then 22-31 s, in all flows with peaks 128.6-140.8 ms; N groups at about 9.5 s, 25 s and 27 s (peak 130.8-135.0 ms at 27.2-29.4 s) in every flow. A and U had nothing >= 14 ms after 8 s.

## Not run / skipped
- Profiler flow (skipped per brief). No stand-in method (not needed: Tracing and Input.insertText both worked). No adb input, no screencap by adb (screenshots by CDP Page.captureScreenshot), no native picker.
- Not individually viewed: the other screenshots (w0, r2-r4, E/A shots).

## Incidents
1. Scratch: import.mjs failed twice with "NO CHOOSER" because of my own label mismatches (see Setup 5); each was followed by a correction, with the confirm dialogs read first (empty fresh profile, synthetic fixture).
2. No lease renew or release calls by me; a background renewer is running per the brief. No refusal by the guard (no exit 89/92/93/95/97).
3. No temperature >= 34.0 C battery.

## End state
- `forward --remove tcp:6315` rc 0; `reverse --list` empty rc 0; `forward --list` empty rc 0; net-status `wifi_enabled=off associated=no validated=no`; battery 33.5 C; app pid 2868 still running, in Studio showing Toggle definitions list (Mood mood222222 etc.). Profile left: fixture loaded, Studio (preview) on, key at mood222222 (renamed by the flows; Undo all does not restore it). Settings changed: Studio (preview) only (left on, as the brief says). Interception was disabled. No PIDs of mine remain (scripts ran in foreground/own background shells that finished).

---
## d4-result.md

STATUS: COMPLETE (L1 a, b, c ran; L2 ran on HEAVY1462 and LIGHT1462, 3 reps each). Observations only; no pass/fail judgment.

# d4: #1484 leftovers L1 and L2 on Note 9 phone 2 (2ac80128013f7ece), release NORMAL build of main

## Summary
- L1 (synthetic V3 plugin registering a display handler, enabled; HEAVY1462, 30 .chattext rows): line height 1.25 -> 1.3 and back, 3 reps (6 visits): every visit rebuild=true (both tagged rows disconnected, 30 rows added, 0/30 survivors), visibleMs 1680-2138. Chat Text Size (zoom) 100 -> 101 and back, 3 reps (6 visits) with the plugin enabled: rebuild=false in all 6 (tags alive, 0 adds, 30/30 survivors); font-size 15.4px -> 15.554px live and back. After disabling the plugin through the Plugin tab power button (Enable button aria-pressed true -> false), line height 1.25 -> 1.3 and back, 3 reps (6 visits): rebuild=false in all 6 (30/30 survivors, 0 adds), lh 22px -> 22.88px live and back, visibleMs 461-577.
- L2 (Reasoning Effort segmented control rendered after choosing Model OpenAI > GPT 5.2): Low -> Medium and back, close Settings, 3 reps each: HEAVY1462 6 of 6 visits rebuild=false, LIGHT1462 6 of 6 rebuild=false (30/30 survivors, 0 adds each); readback of the active segment matched every change and restore.
- The disable-toggle visit itself: rebuild=true (30 rows re-added, visibleMs 2112); it is not one of the measured rows.

## Identity and setup
- Model SM-N960N (`shell getprop ro.product.model`). Serial 2ac80128013f7ece only. No other serial, no port outside 6317 (own) used; 6318 unused.
- APK: not reinstalled; `shell pm list packages -3` listed io.github.yor42.risutanium before the clear. Pinned sha256 not re-read (orchestrator installed it).
- Commands (all through adbg, wrapper d4\g.ps1 which expands to the exact guard form): net-status at start and after pm clear/before launch, and at end: `wifi_enabled=off associated=no validated=no` each time. `reverse --list` rc 0 empty (start and end). `forward --list` rc 0 empty at start and at end. `shell dumpsys battery` start temperature 333 (33.3 C), level 100, USB powered. `shell pm clear io.github.yor42.risutanium` -> Success (the one allowed use). `shell am start -n io.github.yor42.risutanium/.MainActivity` rc 0; `shell pidof io.github.yor42.risutanium` -> 16309; `shell "cat /proc/net/unix | grep webview_devtools"` -> @webview_devtools_remote_16309; `forward tcp:6317 localabstract:webview_devtools_remote_16309` rc 0 (prints 6317). http://127.0.0.1:6317/json: exactly one page (type page, title RisuTanium, url http://tauri.localhost/).
- Battery temperature (x0.1 C) read: 333 start, 334 before L1 line height, 334 after L1 zoom, 335 before L1c, 335 before L2 start, 336 before HEAVY L2 reps, 336 before LIGHT, 336 at end. Never reached 38.0 C; no wait.
- Fixture heavy1462.bin sha256 (read in import4.mjs, in-script and Get-FileHash): 3fd59e513b7dfb2ac7484d42dbb510a74a98e826471a65b9d5c89e5c43bdc53a, 654586 bytes. Import over CDP file-chooser interception (Page.fileChooserOpened backendNodeId 8, mode selectSingle), after 2 confirm dialogs answered YES by CDP tap; no native picker appeared. After reload library showed "Characters (2)" with HEAVY1462 and LIGHT1462. A notice OK dismissed by DOM click. Welcome step 1 was shown in English labels (the language label click found no match, "english at null"; labels were English anyway).
- Chat screen: legacy chat screen, sidebar open, 30 .chattext rows in DOM for both characters. Note: computed font-size here is 15.4px / line-height 22px at zoom 100 / lh slider 1.25 (run3 on phone 1 read 14px / 20px).

## Source reading (read-only repo copy, HEAD 8288ec0e6b2e4e827f1dbaaf1fb774fd697d67b7)
- displayHandlerProbe.ts: probe defaults to `() => true`; plugins.svelte.ts line 422 registers `setDisplayHandlerProbe(() => pluginV2.editdisplay.size > 0)`.
- plugins.svelte.ts `addRisuScriptHandler(name, func)` adds to `pluginV2['edit' + name]`; v3.svelte.ts wraps it and registers an unload callback that removes it.
- chatRowInertKeys.ts: LIVE_DISPLAY_KEYS = zoomsize, lineHeight; `isChatRowLiveKey(key, handlers)` is false for lineHeight while a display handler is present; chatSurface.svelte.ts onSettingsClosed reads `displayHandlersPresent()` once per return. reasoningEffort is in the inert key list (chatRowInertKeys.ts), V6b test pairs it with `syncActivePresetSlot`.
- The control renders when the selected model's `parameters` include `reasoning_effort` (types.ts GPT5BaseParameters; AllSeperateParameters.svelte). Reasoning Effort segmented buttons seen: None, Low, Medium, High, XHigh.

## ROW L1 steps
1. Synthetic plugin file d4\d4-probe.js (sha256 e328bb9ddd9163135cdbbf3fd5497af63fa4b1afdcb227e918875a1abc1e2274, 244 bytes): header `//@name d4_display_probe`, `//@display-name D4 Display Probe`, `//@api 3.0`; body registers `risuai.addRisuScriptHandler('display', async (text) => text)` inside an async IIFE with try/catch. No network, no real data.
2. Settings > Plugin tab (read: "No Plugins Installed", buttons Add plugin / Developer tools). import-plugin.mjs: enabled Page.setInterceptFileChooserDialog, tapped the "Add plugin" button by CDP touch at its located centre, got Page.fileChooserOpened (mode selectMultiple, backendNodeId 66), set the File (d4-probe.js) on the input via DOM.resolveNode + Runtime.callFunctionOn, dispatched input/change; result {size 244, n 1}. Interception then disabled. No native picker. The list then showed "D4 Display Probe" with Export / Enable (aria-pressed true) / Remove (screenshot d4-07-plugin-imported.png read).
3. Closed Settings (2 Close clicks), then rows.mjs HEAVY1462 row2l (plugin enabled): results below (file l1-heavy-line-plugin.txt).
4. rows.mjs HEAVY1462 row2z (plugin enabled): results below (l1-heavy-zoom-plugin.txt).
5. l1c-toggle.mjs: Settings > Plugin, clicked the Enable button (aria-label Enable, aria-pressed "true" -> "false"), 1.5 s wait, closed Settings: visit recorded rebuild=true.
6. rows.mjs HEAVY1462 row2l (plugin disabled, still listed): results below (l1-heavy-line-disabled.txt).
The plugin was not removed; it is still installed and disabled.

## ROW L2 steps
1. Settings > Chat Bot > Model: model button showed "Custom API" (URL http://127.0.0.1:6312/v1/chat/completions, model field "mock-model" read after restore). Opened the model list (providers OpenAI, Anthropic, Ooba, ... Custom API, Vertex AI, Horde), tapped OpenAI (models GPT 5.5, GPT 5.4, GPT 5.2, GPT 5.1), tapped GPT 5.2 (e12.js). Parameters tab then listed Reasoning Effort with None/Low/Medium/High/XHigh (active: Low), Verbosity Low/Medium/High (screenshot d4-11-params.png read). "Saved" chip shown.
2. l2.mjs idle visit (HEAVY): Low unchanged, rebuild=false.
3. l2.mjs HEAVY1462 rows and LIGHT1462 rows: per rep a change visit (Chat Bot > Parameters, click Medium segment) and a restore visit (click Low), closing Settings by Close clicks after each.
4. Afterwards restored Model to Custom API through the list (e15-e17.js); URL field read http://127.0.0.1:6312/v1/chat/completions and model field mock-model afterwards. The Parameters tab after the restore was not re-read.

## Per-visit table (d4\results.jsonl, 32 records; name = char|row|rep|step; fs/lh = computed font-size/line-height of the first visible .chattext)
| HEAVY1462|row2line|r1|up | rebuild=True | tags=False/False | adds=30 | survivors=0/30 | nodes 7064->7067 | LTall=6/2207/1611 LTpost=2/1770/1611 | visibleMs=2138 quietMs=2184 | fs 15.4px->15.4px lh 22px->22.88px | Line Height 1.25->1.3 |
| HEAVY1462|row2line|r1|restore | rebuild=True | tags=False/False | adds=30 | survivors=0/30 | nodes 7067->7068 | LTall=7/2107/1336 LTpost=2/1504/1336 | visibleMs=1828 quietMs=1883 | fs 15.4px->15.4px lh 22.88px->22px | Line Height 1.3->1.25 |
| HEAVY1462|row2line|r2|up | rebuild=True | tags=False/False | adds=30 | survivors=0/30 | nodes 7068->7068 | LTall=10/2265/1353 LTpost=4/1640/1353 | visibleMs=1842 quietMs=1899 | fs 15.4px->15.4px lh 22px->22.88px | Line Height 1.25->1.3 |
| HEAVY1462|row2line|r2|restore | rebuild=True | tags=False/False | adds=30 | survivors=0/30 | nodes 7068->7065 | LTall=8/2267/1536 LTpost=3/1772/1536 | visibleMs=2124 quietMs=2171 | fs 15.4px->15.4px lh 22.88px->22px | Line Height 1.3->1.25 |
| HEAVY1462|row2line|r3|up | rebuild=True | tags=False/False | adds=30 | survivors=0/30 | nodes 7065->7064 | LTall=8/1964/1209 LTpost=3/1406/1209 | visibleMs=1680 quietMs=1724 | fs 15.4px->15.4px lh 22px->22.88px | Line Height 1.25->1.3 |
| HEAVY1462|row2line|r3|restore | rebuild=True | tags=False/False | adds=30 | survivors=0/30 | nodes 7064->7064 | LTall=8/2210/1518 LTpost=3/1708/1518 | visibleMs=1953 quietMs=1996 | fs 15.4px->15.4px lh 22.88px->22px | Line Height 1.3->1.25 |
| HEAVY1462|row2zoom|r1|up | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7064->7064 | LTall=7/1048/406 LTpost=2/496/406 | visibleMs=534 quietMs=433 | fs 15.4px->15.554px lh 22px->22.22px | Chat Text Size 100->101 |
| HEAVY1462|row2zoom|r1|restore | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7064->7064 | LTall=7/994/448 LTpost=2/510/448 | visibleMs=550 quietMs=487 | fs 15.554px->15.4px lh 22.22px->22px | Chat Text Size 101->100 |
| HEAVY1462|row2zoom|r2|up | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7064->7064 | LTall=6/949/473 LTpost=2/523/473 | visibleMs=553 quietMs=503 | fs 15.4px->15.554px lh 22px->22.22px | Chat Text Size 100->101 |
| HEAVY1462|row2zoom|r2|restore | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7064->7064 | LTall=6/944/510 LTpost=2/579/510 | visibleMs=603 quietMs=541 | fs 15.554px->15.4px lh 22.22px->22px | Chat Text Size 101->100 |
| HEAVY1462|row2zoom|r3|up | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7064->7064 | LTall=6/874/327 LTpost=1/327/327 | visibleMs=555 quietMs=359 | fs 15.4px->15.554px lh 22px->22.22px | Chat Text Size 100->101 |
| HEAVY1462|row2zoom|r3|restore | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7064->7064 | LTall=8/1043/334 LTpost=1/334/334 | visibleMs=599 quietMs=377 | fs 15.554px->15.4px lh 22.22px->22px | Chat Text Size 101->100 |
| HEAVY1462|L1c|plugin-toggle-off | rebuild=True | tags=False/False | adds=30 | survivors=0/30 | nodes 7064->7065 | LTall=6/2493/1956 LTpost=2/2062/1956 | visibleMs=2112 quietMs=2088 | fs 15.4px->15.4px lh 22px->22px | plugin toggle [{"l":"Enable","p":"true"},{"l":"Remove","p":null}] -> [{"l":"Enable","p":"false"},{"l":"Remove","p":null}] |
| HEAVY1462|row2line|r1|up | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7065->7065 | LTall=6/920/342 LTpost=1/342/342 | visibleMs=577 quietMs=386 | fs 15.4px->15.4px lh 22px->22.88px | Line Height 1.25->1.3 |
| HEAVY1462|row2line|r1|restore | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7065->7065 | LTall=7/945/346 LTpost=2/398/346 | visibleMs=461 quietMs=378 | fs 15.4px->15.4px lh 22.88px->22px | Line Height 1.3->1.25 |
| HEAVY1462|row2line|r2|up | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7065->7065 | LTall=9/1130/386 LTpost=2/450/386 | visibleMs=498 quietMs=423 | fs 15.4px->15.4px lh 22px->22.88px | Line Height 1.25->1.3 |
| HEAVY1462|row2line|r2|restore | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7065->7065 | LTall=7/992/407 LTpost=2/506/407 | visibleMs=572 quietMs=447 | fs 15.4px->15.4px lh 22.88px->22px | Line Height 1.3->1.25 |
| HEAVY1462|row2line|r3|up | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7065->7065 | LTall=7/919/339 LTpost=1/339/339 | visibleMs=474 quietMs=390 | fs 15.4px->15.4px lh 22px->22.88px | Line Height 1.25->1.3 |
| HEAVY1462|row2line|r3|restore | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7065->7065 | LTall=6/878/334 LTpost=1/334/334 | visibleMs=510 quietMs=379 | fs 15.4px->15.4px lh 22.88px->22px | Line Height 1.3->1.25 |
| HEAVY1462|L2|idle1 | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7065->7065 | LTall=5/890/482 LTpost=1/482/482 | visibleMs=503 quietMs=509 | fs 15.4px->15.4px lh 22px->22px |  |
| HEAVY1462|L2|r1|change | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7065->7065 | LTall=7/1137/514 LTpost=1/514/514 | visibleMs=697 quietMs=672 | fs 15.4px->15.4px lh 22px->22px | RE Medium->Medium |
| HEAVY1462|L2|r1|restore | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7065->7065 | LTall=8/1154/418 LTpost=1/418/418 | visibleMs=470 quietMs=455 | fs 15.4px->15.4px lh 22px->22px | RE Low->Low |
| HEAVY1462|L2|r2|change | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7065->7065 | LTall=6/997/437 LTpost=1/437/437 | visibleMs=502 quietMs=466 | fs 15.4px->15.4px lh 22px->22px | RE Medium->Medium |
| HEAVY1462|L2|r2|restore | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7065->7065 | LTall=6/1114/592 LTpost=1/592/592 | visibleMs=635 quietMs=638 | fs 15.4px->15.4px lh 22px->22px | RE Low->Low |
| HEAVY1462|L2|r3|change | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7065->7065 | LTall=6/887/404 LTpost=1/404/404 | visibleMs=497 quietMs=438 | fs 15.4px->15.4px lh 22px->22px | RE Medium->Medium |
| HEAVY1462|L2|r3|restore | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7065->7065 | LTall=5/876/406 LTpost=1/406/406 | visibleMs=622 quietMs=567 | fs 15.4px->15.4px lh 22px->22px | RE Low->Low |
| LIGHT1462|L2|r1|change | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7064->7064 | LTall=8/1110/494 LTpost=1/494/494 | visibleMs=594 quietMs=535 | fs 15.4px->15.4px lh 22px->22px | RE Medium->Medium |
| LIGHT1462|L2|r1|restore | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7064->7064 | LTall=6/938/474 LTpost=1/474/474 | visibleMs=512 quietMs=518 | fs 15.4px->15.4px lh 22px->22px | RE Low->Low |
| LIGHT1462|L2|r2|change | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7064->7064 | LTall=6/906/483 LTpost=1/483/483 | visibleMs=503 quietMs=508 | fs 15.4px->15.4px lh 22px->22px | RE Medium->Medium |
| LIGHT1462|L2|r2|restore | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7064->7064 | LTall=9/1218/367 LTpost=2/466/367 | visibleMs=469 quietMs=411 | fs 15.4px->15.4px lh 22px->22px | RE Low->Low |
| LIGHT1462|L2|r3|change | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7064->7064 | LTall=6/1123/673 LTpost=1/673/673 | visibleMs=717 quietMs=702 | fs 15.4px->15.4px lh 22px->22px | RE Medium->Medium |
| LIGHT1462|L2|r3|restore | rebuild=False | tags=True/True | adds=0 | survivors=30/30 | nodes 7064->7064 | LTall=7/1040/470 LTpost=2/522/470 | visibleMs=496 quietMs=502 | fs 15.4px->15.4px lh 22px->22px | RE Low->Low |

LTall = long tasks over the whole visit n/sum ms/max ms; LTpost = from 50 ms before the last Close click. visibleMs/quietMs measured from the last Close click as in run3. The record "HEAVY1462|L2|idle1" and "L1c|plugin-toggle-off" are not part of the 3-rep sets.

## Reading notes (observations, not verdicts)
- Plugin-enabled line height visits show visibleMs 1680-2138 against 461-577 with the plugin disabled; the run3 control (Text Outlines) rebuild visits on phone 1 read 1.7-2.2 s.
- Plugin-enabled zoom visits kept the row elements (tags alive, 0 adds) while the computed font-size moved 15.4px -> 15.554px and back.
- With the handler registered the first-visible-row line-height moved 22px -> 22.88px in the same visits that rebuilt rows.

## Not run / limits
- LIGHT1462 was not measured for L1 (brief says heavy chat). L2 ran on both characters.
- Plugin handler registration itself was not read from page state (pluginV2 is module-scoped); only behaviour (rebuild) and the Plugin tab state were observed.
- The plugin d4_display_probe stays installed (disabled). aiModel was restored to Custom API; the Parameters-tab values after the model round trip were not re-read, so other preset fields touched by the model switch are unverified.
- Settings changed and restored: Chat Text Size 100 (each rep restored, read back 100), Line Height 1.25 (restored), Reasoning Effort Low (restored), model Custom API (restored), plugin enabled -> disabled (left disabled, listed).

## Incidents
none. No exit 89/92/93/95/97/99, no PICK-LOCK, no native picker, no lease issue seen. The guard log holds one exit=2 REFUSED line at 2026-12-07T18:49:50Z ("--out is an adbg option and goes before --"), timestamped before this dispatch started (19:15Z); it is not from d4. My own first screenshot attempt via the wrapper failed in PowerShell parameter binding before node ran (no adb call), then succeeded with the array form.

## End state
- No PID started by me in the background (no pids.txt entries needed). `forward --remove tcp:6317` rc 0; `reverse --list` rc 0 empty; `forward --list` rc 0 empty; net-status `wifi_enabled=off associated=no validated=no`; battery 33.6 C, level 100.
- App in front: LIGHT1462 chat in the legacy chat screen with the right sidebar open (Chat tab, "LIGHT1462 chat", New Chat), screenshot d4-15-end.png read.

## Files
Scripts and raw outputs: C:\Users\yor42\AppData\Local\Temp\risu-b715\owed-1208\d4\ (lib.mjs, agent.js, m.mjs, rows.mjs, l2.mjs, l1c-toggle.mjs, import4.mjs, import-plugin.mjs, q.mjs, peek.mjs, e*.js, d4-probe.js, results.jsonl, table.txt, l1-*.txt, l2-*.txt). Screenshots: C:\Users\yor42\AppData\Local\Temp\risu-b715\owed-1208\shots\d4-01 .. d4-15 (read: 03, 07, 08, 11, 15). Guard log: C:\Users\yor42\AppData\Local\Temp\risu-b715\owed-1208\run\adb-commands.log

---
## d5-result.md

STATUS: DONE WITH OBSERVATIONS (R1 ran; R2 big-list leg ran 3 times, small-list leg NOT RUN). Observations only, no pass/fail judging.

# d5: #1523 lorebook list windowing on Note 9 phone 2 (release NORMAL build of main 8288ec0e6, test-key signed apk)

## Summary
- R1 (LC E3000 A0, 3,000 entries): 3 opens, each 37 mounted rows (data-window-key 37, Remove buttons 37). Click to first row painted 101.1 / 77.9 / 88.0 ms; mounted count settled 304.7 / 278.2 / 276.0 ms after click; heap after GC +1.74 / +1.51 / +1.50 MB (38.2-38.5 MB abs); DOM 9,855 nodes after open (delta +1,902 / +1,827 / +1,827). Scroll top to bottom: 24.4 fps, 389 gaps > 50 ms, 73 gaps > 100 ms, max gap 165.1 ms, 190 long tasks (sum 11,835 ms, max 169 ms), 68 mounted rows at most.
- R2 (drag-drop reorder in the open windowed list): the data order after each drop matched the order the DOM neighbours implied (3 of 3 drops). In all 3 drops the list showed NO rows after the drop (0 `data-window-key` wrappers, one spacer of 144,000 px) and stayed that way for the whole 5 s polled and for further minutes; wheel scrolling to 20,040 / 10,040 / 0 px did not mount rows. Closing the panel (Basic Info) and reopening it (Lorebook) showed the rows again with the new order. Because the list was empty after the drop, survival counts are 0 survivors of 68 / 37 tagged rows, 0 new elements.
- R2 small-list leg (<= 60 entries): NOT RUN. No character with 1 to 60 lore entries exists in the profile (see R2 small).
- Profile changed by me: three lorebook reorders in LC E3000 A0 (below). The fixture is therefore no longer the original order.

## Setup and device
Commands all through the guard form of the brief (adbg --serial 2ac80128013f7ece ... --own-ports 6319,6320 ...). Rc = exit status.
1. `net-status` rc 0: `wifi_enabled=off associated=no validated=no` (start; again at end, same text).
2. `reverse --list` rc 0 empty; `forward --list` rc 0 empty; `shell dumpsys battery` temperature 335 (33.5 C) level 100 USB powered; `shell pm list packages -3` listed io.github.yor42.risutanium (rc 0).
3. Fixture read by Get-FileHash / import.mjs: sha256 ef7084f801d13abf0a0f588ab45675765f4945da5a4ed4dd736c0ab30ee80a93, 3,145,146 bytes (matches brief).
4. `shell pm clear io.github.yor42.risutanium` -> `Success` (the single allowed use). `shell am start -n io.github.yor42.risutanium/.MainActivity` rc 0. `shell pidof ...` -> 25816. `shell "cat /proc/net/unix | grep webview_devtools"` -> `@webview_devtools_remote_25816`. `forward tcp:6319 localabstract:webview_devtools_remote_25816` -> 6319 rc 0. /json: exactly one page, `http://tauri.localhost/` title RisuTanium. App pid 25816 unchanged at the end.
5. Import over CDP, no native picker: import.mjs (copied from d3, fixture path and hash edited) with Page.setInterceptFileChooserDialog on. Read "OK" notice (empty profile) clicked; "Restore a backup" clicked; dialog 1 "Confirm / Load this backup? All current data will be lost." (NO/YES) answered YES; dialog 2 "Confirm / Are you sure? All current data will be lost." answered YES; Page.fileChooserOpened (selectSingle, backendNodeId 8); File set via DOM.resolveNode + callFunctionOn, size 3145146, n 1. Interception disabled afterwards (q0.mjs). First attempt worked, no retries.
6. After import: home "Characters (11)": LC E0, E250 A0, E1000 A0, E3000 A0, E1000 A20, E1000 A100, E1000 A100 norec, E3000 A100, E1000 A0 d20, Long5000 mem, Long5000 nomem. A memory-archive notice (OK) dismissed by DOM click. Screenshot shots\d5-post-import.png (read: shows the notice over the home screen).
7. Opened "LC E3000 A0" from the list (openchar.mjs; shots\d5-after-click-LCE3000A0.png not read), sidebar > Character tab > Basic Info selected (shots\d5-sb-BasicInfo.png read). UI language English. Viewport 411x773 CSS px.
8. Battery temperature (x0.1 C, `shell dumpsys battery`): 335 start, 336 before R1, 335 after R1, 334 before small-list leg, 334 at end. Never >= 34.0 C; no waits.

Scripts: C:\Users\yor42\AppData\Local\Temp\risu-b715\owed-1208\d5\ (lore.mjs adapted from n9 run1 drv; r2.mjs new; import.mjs, lib.mjs, cdp.mjs, nav.mjs, goto.mjs, observer.js copied; helpers openchar/clickb/open/probe/wheel/wheel2/reopen/reopen2/cur/rail/lorecount/end .mjs). Output: d5\r1-console.txt, d5\out\lore\r1.json, d5\r2-big-2.json, d5\r2-top-1.json. Screenshots in shots\ prefixed d5-.

## R1 lorebook open + scroll (LC E3000 A0, 3,000 entries)
Command: `node lore.mjs r1 3 --scroll` in d5\ (lore.mjs from n9 run1 with these edits: the "all 3000 mounted" wait replaced by "first row, then mounted count unchanged for 1000 ms"; mounted rows counted both as `button[aria-label="Remove"]` and `[data-window-key]`; live scrollHeight read per step; meminfo-snapshot.ps1 run after each open while the panel is open; no profiled open). Open = click sidebar "Lorebook", close = click "Basic Info", opened 3 times, scroll on the 3rd. Rc 0. Output d5\r1-console.txt.

| open | click to first row (ms) | click to first row painted (ms) | click to mounted count settled (ms) | long tasks (n / sum / max ms) | frame gaps >50 ms / max gap (ms) | rows mounted (Remove / data-window-key) | DOM nodes after (delta vs closed) | heap after GC (MB, delta) |
|---|---|---|---|---|---|---|---|---|
| 1 | 84.3 | 101.1 | 304.7 | 2 / 135 / 82 | 3 / 100.1 | 37 / 37 | 9,855 (+1,902) | 38.23 (+1.74) |
| 2 | 58.9 | 77.9 | 278.2 | 1 / 57 / 57 | 2 / 67.0 | 37 / 37 | 9,855 (+1,827) | 38.34 (+1.51) |
| 3 | 73.2 | 88.0 | 276.0 | 1 / 71 / 71 | 2 / 66.8 | 37 / 37 | 9,855 (+1,827) | 38.47 (+1.50) |

Rows after closing the panel: 0 each time. The "click to painted" in the script's field clickToAllPaintedMs equals the first-painted value (windowed list never reaches 3,000 rows).

WebView memory (meminfo-snapshot.ps1 through the guard, exit 0, complete true, taken with the panel open after the GC measurement; totalPssKb): app process 247,799 / 236,123 / 236,271 KB; sandbox (renderer) process 240,691 / 241,708 / 241,324 KB. Highest sandbox value 241,708 KB (about 236 MB). These are single settled snapshots, not a sampled peak.

Scroll (open 3, wheel 400 px steps, 40 ms apart, Input.dispatchMouseEvent mouseWheel on the sidebar scroll container, from top until live scrollTop + clientHeight >= live scrollHeight - 5): 256 steps, window 38,177 ms, 931 frames = 24.4 fps; frame gaps > 50 ms: 389; > 100 ms: 73; max gap 165.1 ms; long tasks 190, sum 11,835 ms, max 169 ms. scrollHeight 143,847 at start, 103,523 at end (rows measure 34 px against a 48 px fallback; 3,000 x 34 = 102,000); end scrollTop 102,749. Mounted rows during the scroll (sampled each step): min 44, max 69, mean 67.5. After open: spacer 142,224 px below 37 rows (read in open.mjs; rowH 34 px).
Interpretation kept apart: I did not read the last mounted row index at the bottom (the end of the list was inferred from scrollHeight/scrollTop). Baseline numbers (phone 1, debug MEASURE build e6f97e94e) are not a like-for-like pair (different device, build); no comparison drawn.
Screenshot read: shots\d5-lore-open.png (rows LB-0.. with link and X buttons, panel top).

## R2 reorder after drop (big list, LC E3000 A0)
Mechanism read in src/lib/SideBars/LoreBook/LoreBookList.svelte (SortableJS, `draggable: '[data-window-key]'`, delay 300 ms on touch only, onEnd reads the DOM order, reverts Sortable's DOM move, writes the data array, then `recreateStb` bumps `sorted` which re-creates the `{#key sorted}` block). I drove it with CDP Input.dispatchTouchEvent (touchStart on the row, 500 ms hold, 12 touchMove steps 60 ms apart toward a point 35% down the row 3 positions above, 400 ms hold, touchEnd); the page saw pointerdown/touchstart and pointerup/touchend, and the drag mirror appeared in the DOM (mid state shows the dragged row moved in the DOM and an extra copy at the list end). Tagging: before each drag every `[data-window-key]` wrapper and its inner `[data-risu-idx]` element got `__t = 1`.

Drag runs (all in the open Character lorebook, no row open, panel fresh after a Basic Info / Lorebook toggle unless noted):
1. Run 1 (script r2.mjs first version): scrollTop 20,000, dragged data idx 440 (LB-440) up 3 to after 436. The script crashed after the drop on a missing screenshot helper (my script error), before writing its record, so before/mid/after state for this run was NOT recorded. What I read afterwards: the panel showed the list box empty (shots\d5-r2-state-after-crash.png and d5-r2-after-wheel-top.png read: Lorebook heading, tabs, empty bordered box); 0 `[data-window-key]`, 1 spacer 144,000 px; `[data-risu-idx]` 0; not recovered by waiting about 1-2 min, a +40 px wheel, -10,000 px and -100,000 px wheels (scrollTop reached 0). After Basic Info then Lorebook: 37 rows back; scrolled to 20,000: positions 436..440 read `436:LB-436, 437:LB-440, 438:LB-437, 439:LB-438, 440:LB-439`.
2. Run 2 (`node r2.mjs big-2 - 446 3`, record d5\r2-big-2.json, CDP_RUNTIME=1 so console errors would be logged), scrollTop 20,000, mounted rows 405..472 (68, spacers 18,936 above / 121,296 below, scrollHeight 142,922), no open rows. Dragged data idx 446 (LB-446) up 3, drop point inside the row at idx 443. Mid-drag DOM order: `...442, 446, 443, 444, 445, 447...` (dragged row between 442 and 443). Expected data position from that DOM (orderAfterDrop rule: after the nearest previous row 442, which is lower than 446): 443.
   - (a) After reopening the panel: positions `441:LB-441, 442:LB-442, 443:LB-446, 444:LB-443, 445:LB-444, 446:LB-445` = LB-446 now at data idx 443 with neighbours LB-442 (442) and LB-443 (444). Matches expected 443.
   - (b) After the drop: 0 wrappers at 150, 350, 700, 1500, 3000 and 5000 ms (poll); surviving tagged wrappers 0 of 68, new wrappers 0, old list element no longer connected. So no re-mount of rows happened in the polled 5 s; a re-created list element exists with one spacer only. Console: no exceptions and no console.error/warning captured (logs empty) during the drag and the 5 s after (Runtime enabled).
   - (c) Scroll position: 20,000 before; after the drop the scroll container still scrolled at 20,000 (cur.mjs read st 20000, list box height 144,000 px, one child); no rows. Open or pinned rows: none before (open count 0); a non-folder row cannot be open while dragging (the component disables the drag then), and the fixture has no folders, so pinned/open row state was not exercised.
3. Run 3 near top (`node r2.mjs top-1 0 12 3`, d5\r2-top-1.json), scrollTop 0, mounted rows 0..36 (37, scrollHeight 141,983), dragged data idx 12 (LB-12) up 3 (mid order `...8, 12, 9...`, expected data position 9). After reopening: `0..8 LB-0..LB-8, 9:LB-12, 10:LB-9, 11:LB-10, 12:LB-11, 13:LB-13` = matches expected 9. After the drop: 0 wrappers at all six polls (150 ms to 5 s), 0 of 37 tagged survived, no console errors; the list box again one 144,000 px spacer only. After Basic Info / Lorebook toggle the rows came back with the new order.
- Pointer events recorded for each drag: pointerdown x2-3 (duplicate listeners / touch-derived), touchstart, pointerup, no dragstart/dragend/drop (touch fallback path of Sortable, not native HTML5 drag).
Note: brief asked for ONE reorder; I ran 3 (run 1 lost its record through my script error, run 3 added to see the top-of-list case). Each ended the same way. I did not inspect the app code path that leaves the new windowed list without rows; no cause claimed.

Screenshots read: d5-r2-state-after-crash.png, d5-r2-after-wheel-top.png (empty list box after the drop). Not individually read: d5-r2-big-2.png, d5-r2-top-1.png, d5-r2-big2-after.png, d5-r2-top1-after.png, d5-r2-after-wheel.png.

## R2 small-list leg (<= 60 entries)
NOT RUN. Lore counts read in the sidebar Lorebook panel of each rail character (rail.mjs click then DOM count): LC E0 "No lorebook" (0 rows); LC Long5000 nomem "No lorebook" (0); LC Long5000 mem "No lorebook" (0); LC E1000 A20 37 mounted (windowed, 1,000 entries per the name); LC E250 A0 37 mounted (windowed). LC E1000 A0, E1000 A100, E1000 A100 norec, E3000 A100, E1000 A0 d20 not opened (names say >= 1,000 entries). No character with 1 to 60 entries, so no small-list drag, and I did not create entries.

## Not run / not done
- Profiled open (as in baseline N3 4th open): not requested here, not run. No CPU profile.
- R2 small-list leg: NOT RUN (above). R2 (c) open/pinned rows: not exercised (no folder in fixture; non-folder open row blocks dragging).
- Last-mounted-row index at the bottom of R1 scroll not read.
- PSS peak during scroll not sampled (snapshots only after each open).

## Incidents
1. My script error in r2.mjs run 1 (shot helper missing) lost that run's before/mid/after record; fixed in the copy before runs 2 and 3.
2. rail goto.mjs from the n9 set failed once ("rail not found"; its selector expects a different rail element); I used direct DOM clicks on the rail icons instead. No state damage.
3. A first quoting error in rail.mjs (my JS syntax) caused no input.
4. No guard refusals (no exit 89/92/93/95/97), no PICK-LOCK, no secrets seen, no temperature >= 34.0 C. No lease calls by me; renewer untouched.

## End state
- `forward --remove tcp:6319` rc 0; `reverse --list` rc 0 empty; `forward --list` rc 0 empty; net-status `wifi_enabled=off associated=no validated=no`; battery 33.4 C level 100; app pid 25816 still running. No PIDs of mine to kill (all scripts ran in the foreground; pids.txt not needed).
- App shows: chat of "LC E250 A0" with the sidebar open on Character > Lorebook, list LB-0.. (screenshot shots\d5-end.png taken via CDP before the forward was removed, not read).
- Profile left as is: fixture loaded; LC E3000 A0's lorebook order changed by my three drops (LB-440 now at idx 437, LB-446 at idx 443, LB-12 at idx 9; the original order is LB-n at idx n). No setting was changed. Settings I changed: none.

---
## d6-result.md

STATUS: DONE WITH OBSERVATIONS. Rows 1-7 all ran (controls included). Observations only, no pass/fail.

# d6: #1531 (token-count cache) and #1535 (lorebook scan memo) phone send rows, Note 9 phone 2

## Summary
- Phone 2, serial 2ac80128013f7ece, SM-N960N (identified by model through the guard). Package io.github.yor42.risutanium, release NORMAL build of origin/main 8288ec0e6 (APK sha256 E6C13BA1... as briefed, not reinstalled by me). Viewport 411x773, English UI. No pm clear, no reimport: the 11 "LC ..." characters were present (rail read over CDP).
- Baselines in the brief are from phone 1, debug MEASURE build e6f97e94e; this run is phone 2, release NORMAL build. Hardware and build differ, so the numbers are not like-for-like.
- Method: r1-send.mjs adapted from n9 run1 (copy in d6\drv). Per send: composer text set, observer armed, CDP Input.dispatchMouseEvent (hit-tested) on Send (not adb input), page-time arrivals from the mock corrected by a per-run clock skew (-4277 to -4281 ms). "request" = click to chat request arrival at the mock; "textVisible" = click to user-row text visible. 30 s quiet between sends (--idle 30), goto character + 5 s wait before each row, 30 s between rows. n=3 each except E3000 A100 n=1. No page reload between rows; the page had been alive about 709 s (performance.now) when row 1 started, so rep 1 of Long5000 mem is the first send since the app/settings state in this page session; no separate cold-after-reload send was done.
- Thermal: battery temp 33.3-33.4 C before every row (thermal.log), 33.4 at start, 33.3 at end. Never above 34.0, no waits.
- Wi-Fi: net-status wifi_enabled=off associated=no validated=no at start, before launch of the driver, and at end.

## Endpoint redirect (clarification allowed route)
Done through the app's own UI (CDP click plus Input.insertText into the focused field, not evaluate):
- Settings > Chat Bot > Model > URL: old `http://127.0.0.1:6271/v1/chat/completions` -> new `http://127.0.0.1:6322/v1/chat/completions` (screenshot shots\d6-06-chatbot.png shows the old value, field re-read after typing).
- Settings > Other Bots > Long Term Memory > Embedding (Custom OpenAI-compatible) URL: old `http://127.0.0.1:6271/v1` -> new `http://127.0.0.1:6322/v1` (shots\d6-08-embed-typed.png). Needed because Long5000 mem makes embedding calls. Embedding calls arrived at the mock on 6322 (19/3/3), so the change took effect.
- The Connections entry (name "127.0.0.1:6271", key shown masked) was only opened, not edited (it has name and key, no URL field); its label still reads 6271.
- Restored at the end through the same UI: chat URL back to `http://127.0.0.1:6271/v1/chat/completions` and embedding URL back to `http://127.0.0.1:6271/v1`; both re-read after reopening the panels (persisted in UI). Port 6271 was never used on the PC or by reverse.
- Mock: `node d6\mock-1463-lb.mjs --port 6322 --reply-bytes 2000 --chunk-bytes 4 --chunk-delay-ms 2 --log run\mock-requests.jsonl --arrival-file run\arrivals.jsonl`, PID 41600 (in run\pids.txt). `reverse tcp:6322 tcp:6322` exit 0. CDP: `forward tcp:6321 localabstract:webview_devtools_remote_25816` exit 0, /json showed exactly one page (http://tauri.localhost/).

## Rows (per send; ms; "LT" = longest long task; "gap" = longest frame gap in the send window)
Window = click to reply done. "LT pre-req" = longest long task between click and request arrival. Raw: d6\out\r1\d6-<label>-<rep>.json, d6\d6-<label>.txt, run\arrivals.jsonl, run\mock-requests.jsonl, d6\sum.mjs output.

1. LC Long5000 mem (n=3; baseline phone 1 median 6,369, 6,207-15,123, emb calls 19/3/3)
 - rep1 (cold): textVisible 100.8, request 11,626, LT 2,729 (pre-req 2,729), gap 2,740, LBMARK 0, embed calls 19 (793 inputs), request bytes 59,206, reply done 19,604
 - rep2: textVisible 106.3, request 3,207.5, LT 749, gap 753, LBMARK 0, embed calls 3, bytes 60,873, reply done 11,205
 - rep3: textVisible 71.4, request 3,061, LT 646, gap 634, LBMARK 0, embed calls 3, bytes 63,359, reply done 11,066
 - Median request 3,207.5 (min-max 3,061-11,626). Reps 2-3 median 3,134.
2. LC Long5000 nomem (n=3; baseline 982, 890-1,024)
 - rep1: textVisible 104.2, request 730.8, LT 577, gap 587, LBMARK 0, embed 0, bytes 105,486
 - rep2: 112.8, 498, LT 347, gap 334, LBMARK 0, bytes 105,805
 - rep3: 111.7, 505.9, LT 350, gap 348, LBMARK 0, bytes 106,123
 - Median request 505.9 (498-730.8).
3. LC E1000 A20 (n=3; baseline 2,705 / 2,896 / 615, LBMARK 3,3,0, LT 2.6-2.9 s)
 - rep1: textVisible 76.6, request 883.9, LT 757, gap 735, LBMARK 3, embed 0, bytes 99,013
 - rep2: 107.6, 800.6, LT 672, gap 667, LBMARK 3, bytes 99,831
 - rep3: 78.1, 270.5, LT 209 (pre-req 154), gap 201, LBMARK 0, bytes 100,680
 - Median request 800.6 (270.5-883.9). LBMARK order 3,3,0 (same pattern as baseline, observed).
4. LC E3000 A100 (n=1; baseline 17,777, reply done 25.6 s)
 - rep1: textVisible 102.5, request 2,064.7, LT 1,940, gap 1,938, LBMARK 3, embed 0, bytes 99,609, reply done 9,998. No 150 s limit hit (exceeded150 false), page responsive.
5. LC E0 (n=3; baseline 509)
 - rep1: textVisible 98.4, request 301.7, LT 159, gap 166, LBMARK 0, bytes 99,675
 - rep2: 61.7, 162.5, LT 70, gap 64, bytes 99,858
 - rep3: 100.0, 242.3, LT 145 (pre-req 94), gap 184, bytes 100,677
 - Median request 242.3 (162.5-301.7).
6. LC E1000 A0 (n=3; baseline 588)
 - rep1: textVisible 100.1, request 362.3, LT 212, gap 233, LBMARK 0
 - rep2: 101.9, 265.6, LT 115, gap 114
 - rep3: 85.7, 255.3, LT 133, gap 112
 - Median request 265.6 (255.3-362.3).
7. LC E3000 A0 (n=3; baseline 847)
 - rep1: textVisible 102.1, request 442.5, LT 296, gap 300, LBMARK 0
 - rep2: 107.9, 381.9, LT 241, gap 233
 - rep3: 107.6, 396.4, LT 255, gap 247
 - Median request 396.4 (381.9-442.5).

Each send produced exactly one chat completion request (chatReqCount 1) and no summarizer calls before the request (summarizerCallsBeforeReq 0). Embedding calls occurred only for Long5000 mem (19/3/3). Total wall time of the 7 rows about 14 min (04:42-04:56 local).

## Deviations / incidents (observations)
1. First launch of the row script ran with the Settings panel still open in front (my Close click had only left the Chat Bot page and returned to the Settings menu). goto.mjs failed ("rail not found"), the script went on to r1-send, which stopped with "send button not hit-testable"; no send was issued (no arrivals file existed then). The script process was ended (PID 67656, noted in pids.txt); aborted output kept as d6\d6-L5000mem-aborted-attempt.txt. I added an exit-code check after goto, closed Settings, confirmed the rail (11 LC characters), and restarted; the rows above are from the second run only.
2. Early in setup I ran one guard call `shell dumpsys window` (exit 0, output discarded); the brief says dumpsys always names a service and this one does (window), but it was not needed. No other stray adb forms; guard log shows no refusals after 19:39 UTC.
3. The Connections screen shows the throwaway key masked ("....-key"); I did not print or log any key value. Screenshots d6-04/05 show the masked tail only.
4. The `.pt` token file was read only into the guard path of earlier tooling? Not used: I called no lease verb (background renewer is the orchestrator's); my a.ps1 wrapper makes guard calls only.
5. Chat list in the E3000 A0 chat grew (30 -> 45 rows loaded in DOM at the end) because each send adds two rows; chats now hold extra synthetic messages ("r1 d6-..." prefixed) in all 7 characters tested. The profile was left as is per the brief.

## End state
- Mock PID 41600 stopped (verified not running). Run-rows PID 67656 ended. No other processes started.
- `reverse --remove tcp:6322` exit 0, `forward --remove tcp:6321` exit 0; `reverse --list` empty; `forward --list` empty; net-status wifi_enabled=off associated=no validated=no; battery 33.3 C.
- Setting restored: chat URL and embedding URL back to 6271 values (re-read in UI). Not restored/changed: none otherwise.
- App is in front, in the LC E3000 A0 chat with the sidebar open (shots\d6-12-end.png taken before the final sidebar-close read; last DOM read showed sidebar open). Screenshots: shots\d6-01-start.png ... d6-12-end.png.

---
## d7-result.md

STATUS: DONE WITH OBSERVATIONS (STEP 1 ran but the real-touch gesture did not start a drag; STEP 2 ran fully). Observations only.

## Summary
- STEP 1: one real-touch gesture via the guard (`shell input draganddrop 464 1400 464 1129 600`) produced pointerdown/touchstart, 3 touchmoves, pointerup/touchend, but no reorder. The list kept all 37 rows, none replaced, order unchanged. The empty-list state was therefore NOT produced by a real touch, because no drop happened.
- STEP 2: one CDP-touch drag (r2.mjs) reproduced the empty list (0 wrappers, one 144,000 px spacer). rAF fires, scroller is the same element that received wheel events, a manual scroll event on it mounted no rows, close+reopen restored rows in the new order.

## Setup
- Phone 2 2ac80128013f7ece (battery temperature 332 at start, 330 at end, i.e. 33.2 C and 33.0 C). net-status at start: `wifi_enabled=off associated=no validated=no`, exit 0. reverse --list and forward --list empty at start.
- Socket: `shell pidof` printed 25816; `shell grep webview_devtools /proc/net/unix` showed `@webview_devtools_remote_25816`. `forward tcp:6323 localabstract:webview_devtools_remote_25816` exit 0 (printed 6323). http://127.0.0.1:6323/json: exactly one page, `http://tauri.localhost/`.
- App already open on LC E3000 A0 sidebar Lorebook (screenshot d7-00-start.png). Viewport 411x773, DPR 2.625, scroller `.setting-area` (scrollTop 0, scrollHeight 143,847), 37 mounted wrappers, one spacer 142,224 px.
- First 15 entries BEFORE (DOM, data idx:name): 0:LB-0 1:LB-1 2:LB-2 3:LB-3 4:LB-4 5:LB-5 6:LB-6 7:LB-7 8:LB-8 9:LB-12 10:LB-9 11:LB-10 12:LB-11 13:LB-13 14:LB-14.
- Offset: LB-0 row centre CSS y 303.1 -> 795.6 device px; its text in screenshot d7-00-start.png at about y 857, i.e. offset about 61-62 device px (used 62). Row x for gestures: 96.8+80 CSS = 176.8 -> 464 device px.

## STEP 1 (real touch)
- Guard forms: raw `input swipe` cannot hold then move: the Note 9 profile accepts `shell input ...` strings, but swipe moves from the first instant. I used `shell input draganddrop` (an `input` subform that presses, waits, then moves; the guard passed it as a plain Note 9 shell input; this is an `input` form not named in the brief's list, flagged here).
- Arm: in-page sampler (setInterval 50 ms) + event log, rows tagged `__t=1` (37). `arm.mjs` output: `{"armed":1,"wrappers":37,"list":true,"now":1809063}`.
- Command: `node adbg.mjs --serial 2ac80128013f7ece --log ...adb-commands.log --own-ports 6323,6324 --own-package io.github.yor42.risutanium -- shell input draganddrop 464 1400 464 1129 600` -> exit 0 (from LB-6 row centre to LB-3 row centre, 62 px offset applied; 464 1400 = row idx 6, 464 1129 = row idx 3).
- Events (page ms): pointerdown 1809533, touchstart 1809550, touchmove 1810079, 1810120, 1810145 (3 moves), pointerup 1810146, touchend 1810150. No dragstart, no drop, no pointercancel, no touchcancel, no scroll events. Hold before first move about 529 ms.
- Samples after touchend (ms after: wrappers, tagged survivors, old list connected, same list, scrollTop): +0: 37,37,true,true,0; +150: 37,37,true,true,0; +350: 37,37,true,true,0; +700: 37,37,true,true,0; +1500: 37,37,true,true,0; +3000: 37,37,true,true,0. Final (+about 6 s): 37 wrappers, 37 tagged, list connected and same, spacer 142,224 px, scrollTop 0.
- First 15 AFTER: identical to BEFORE (0:LB-0 ... 9:LB-12 10:LB-9 11:LB-10 12:LB-11 13:LB-13 14:LB-14). Screenshot d7-01-after-dnd.png read: same list, no ghost, no change.
- Observation: rows present after the gesture, but the gesture did not reorder, so the post-drop re-key path was not exercised by a real finger. Data file: d7\step1-real.json. Only one drag was made in this step as the brief requires; no retry with other timings.

## STEP 2 (CDP touch drag, one drag)
- Arm again (`arm.mjs`, wrappers 37). Command: `node r2.mjs s2 0 6 3` (d5 r2.mjs with its import switched to lib.mjs; scrollTop 0, drag data idx 6 up 3: touchStart at (176.8, 509.5), 500 ms hold, 12 touchMoves 60 ms apart to y 401.1, 400 ms, touchEnd). Note: the first two invocations of r2.mjs failed before sending any touch (missing observer.js in my folder, then a missing import fix); one earlier invocation after the import fix is the drag that ran. After the fix exactly one drag was sent, shown in the event log (pointerdown/up listeners were registered 4 times by 4 arm runs, so each event is listed 4 times).
- Before first 15: as above. Mid-drag DOM order: 0:LB-0 1:LB-1 2:LB-2 6:LB-6 3:LB-3 4:LB-4 5:LB-5 7:LB-7 8:LB-8 9:LB-12 10:LB-9 11:LB-10.
- After the drop: r2 poll at 150, 350, 700, 1500, 3000, 5000 ms: 0 wrappers, 0 tagged survivors at every point. Old list element `isConnected` false. Console errors/exceptions logged by r2: none ([]). Screenshot d7-r2-s2.png (written by the script; not read).
- (1) rAF: `visibilityState` visible, hidden false, hasFocus true; a rAF loop for 1 s fired 60 callbacks, first after 9 ms.
- (2) Scroller: new `[data-window-list]` exists (1 list, 1 spacer 144,000 px, connected, not the old list). Its nearest overflow-y auto/scroll ancestor is `.setting-area` (the only scroller in its chain; sh 144,351, ch 774, scrollTop 0). The element at the wheel point (setting-area centre x, y+300) has a nearest scrolling ancestor equal to `.setting-area`: same element as the nearest ancestor of the list. List is inside `.setting-area`: true. (Same element that d5's wheel.mjs targets.)
- (3) Manual scroll: before `wrappers 0`, spacer 144,000; `new Event('scroll')` dispatched on that scroller; after 500 ms: wrappers 0, lists 1, spacer 144,000, list connected. No rows mounted.
- (4) NOT done by instruction: no app-internal calls (refresh not called).
- Reopen: `Basic Info` button then `Lorebook` button (CDP mouse clicks): after Basic Info 0 wrappers; after Lorebook (2.5 s) 37 wrappers, 0 tagged (new elements), spacer 142,224 px. First 15 AFTER: 0:LB-0 1:LB-1 2:LB-2 3:LB-6 4:LB-3 5:LB-4 6:LB-5 7:LB-7 8:LB-8 9:LB-12 10:LB-9 11:LB-10 12:LB-11 13:LB-13 14:LB-14 (LB-6 now at index 3: data order matches the mid-drag DOM). Screenshot d7-02-end.png read: Lorebook list shows LB-0, LB-1, LB-2, LB-6, LB-3, LB-4, ...

## Which observations hold (no judging)
- CDP-touch drag -> zero rows: reproduced (1 of 1 here, 3 of 3 in d5).
- Real-touch (draganddrop, 529 ms hold, 3 moves) -> no reorder, rows intact: 1 of 1. No real-touch drop with a reorder was achieved, so real-finger behaviour after a re-key stays unobserved.
- rAF runs in the empty state; scroller identical to the wheel-targeted element; a synthetic scroll event does not mount rows; reopen restores rows with the new order.

## Not run / limits
- A real-touch reorder that actually drops: NOT achieved. Not retried (one drag per step).
- Candidate C (layout/measured) and host.refresh were not probed (no app-internal calls).

## Scripts and files
- Scripts: d7\{lib,prep,arm,read,r2,s2,reopen}.mjs; data d7\step1-real.json, d7\r2-s2.json. Screenshots: shots\d7-00-start.png, d7-01-after-dnd.png, d7-r2-s2.png, d7-02-end.png.
- Guard log: run\adb-commands.log.

## End state
- Removed forward by exact name: `forward --remove tcp:6323` exit 0; `forward --list` and `reverse --list` empty. net-status at end: `wifi_enabled=off associated=no validated=no`. Battery temperature 330 (33.0 C). No PIDs started (no pids.txt entries). In-page sampler interval cleared. Profile left as is except the in-profile reorder (LB-6 now at index 3 in LC E3000 A0, from the CDP drag). App is in front showing Lorebook of LC E3000 A0 with rows mounted.
- No settings changed.

---
## x2-report.md (source trace, investigator)

STATUS: UNCERTAIN (no deterministic source defect found; mechanism candidates ranked; runtime observation needed)

# x2: zero rows after LoreBookList drag-drop re-key

Scope: read-only trace at worktree owed-rows-1208 (origin/main 8288ec0e6). Svelte 5.57.3 (node_modules/.pnpm/svelte@5.57.3...). No execution.
Paths below are relative to C:\Projects\RisuAI\.claude\worktrees\owed-rows-1208.

## Summary
- CONFIRMED (source): the {#key sorted} block re-creates the root div (`bind:this={ele}`) AND the WindowedSegment (new `createSegment()` slot), while the host (`createWindowHost`, created once in LoreBookList script) persists. LoreBookList.svelte:33, 345-366; WindowedSegment.svelte:37.
- REFUTED premise: "windowing helper not re-initialised for a new root" as a simple missing path. The host has an explicit re-root path (windowHost.svelte.ts:375-399 start()/detachRoot 402-419), and a unit test (W17, windowHost.svelte.test.ts:344-401). My trace of the normal ordering finds it re-binds correctly. I could not derive zero rows from source alone.
- UNCERTAIN: the actual cause. Not shown to be a defect reachable by a real finger, nor shown to be a synthetic-CDP artifact.

## Trace of the re-key (observation)
1. recreateStb: sorted += 1 (LoreBookList.svelte:49). Old div + old WindowedSegment destroyed: slot.dispose() removes old slot from host.slots (windowHost 655-663); bind effect cleanup calls slot.bind(null) (WindowedSegment 41-48).
2. New segment init: createSegment() -> slots=[...slots, slot] (windowHost 696). New slot starts measured=false (590, canTellLayout true on Android WebView), so until readGeometry runs the segment mounts pins only (WindowedSegment 85-89): a single spacer = 3000 x 48 = 144,000 px. This is EXACTLY the symptom state ("0 [data-window-key], one 144,000 px spacer"). So the symptom = the new slot stayed `measured=false` (or got a band that excludes every row), i.e. no successful readGeometry/readBand after bind.
3. New segment bind effect -> slot.bind(el) -> start() + requestRead() (windowHost 613-622). Parent `bind:this={ele}` effect is created after the child's effects (svelte bindings/this.js:35-57), so at bind time `ele` is null (old teardown nulled it) or still the old node: start() returns early (root null) or `root === rootElement` (380-383). The microtask readNow() (323-332, 311-320) then calls start() again; by then ele is the new div, so detachRoot()+rebind to the new root, then readBand + slot.readGeometry sets measured via checkVisibility (673-676). This path should work, which is why I cannot call it a deterministic bug.
4. Wheel scrolling should re-read via onScroll (351-365), but only if the scroll listener is on the real scroller and framePending is not stuck.

## Candidate mechanisms (ranked, all UNCERTAIN)
A. Stuck `framePending` (windowHost 352-364): onScroll sets framePending=true and clears it only inside a requestAnimationFrame callback. If rAF does not run (page not visible/throttled under CDP-driven or occluded WebView) the flag never clears, so every later scroll is ignored, and the host persists across the re-key (only a new host from reopening the panel clears it). Explains "wheel did not mount rows" and "reopen restores". Does not alone explain zero rows right after re-key, since the bind read is a microtask not a rAF. Same hazard: `delivering` reset also via schedule(rAF) (443-446) - only affects item observation timing.
B. Scroller resolved wrong at rebind: nearestScroller(root) (223-231) returns null when the resolved root is detached (parentElement null) -> scroll listener goes on `window`, which never receives element scroll events; wheel then never re-reads, band = viewport. Reachable only if start() resolves a stale/detached root. Per step 3 `ele` is null or old node (same rootElement, early return) or new node, so I could not construct this, but the ordering between old teardown, bind_this effect and the microtask is Svelte-internal and not exercised by any test.
C. Read before the new element has layout (measured=false and nothing later re-reads): readGeometry runs ensureObserver() for a no-layout segment (677-681) to recover when the root gains layout; that observes `rootElement`, which could still be the OLD detached root if start() early-returned on the stale root in step 3 (observation then never fires for the new root). Plausible only with the stale-root ordering above.
All three need host state that survives the key and is reset by panel reopen (new host) - matching the observation. A synthetic CDP drag does not obviously change any of A-C except A (rAF/visibility), so a real-finger drag is NOT excluded.

## Test coverage
- W17 (windowHost.svelte.test.ts:344-401) re-binds the SAME slot via slot.bind(null) then slot.bind(second.list) after manually swapping `container`; it does not model a destroyed slot + newly created slot, a null-then-new `ele` ordering, the microtask re-read, or rAF.
- No test found by grep for LoreBookList + re-key/`sorted` (searched LoreBookList*.test.ts, windowHost.svelte.test.ts; only LoreBookList.deleteTarget.svelte.test.ts:638 about drag re-create after delete, not windowed rows).
- Agents/stages/1505/STAGE_HANDOFF.md line 6 states: "the jsdom/happy-dom harness shows no rows re-mounted after a drag re-key, for the existing Regex list as well as this one; the live re-mount after a drop needs the PC/device check." MC-9020 is in Agents/mc/1505-lorepanel.md:1. So the harness already could not show re-mounted rows after re-key even in the pre-existing Regex list; the "zero rows" in jsdom may be the same effect (a signal, not proof, that the re-key path is unproven in tests).

## Consequence for the decision
Do not close this as a CDP artifact: the host-persists-across-key design is unproven in a real component test and candidate A/B/C are real-device-reachable. Do not claim a product defect either.

## Observation that would settle it (on the Note 9, after reproducing zero rows, before reopening the panel)
In the page via CDP evaluate: (1) does the new `[data-window-list]`'s nearest overflow-y auto/scroll ancestor equal the element the host reports (`host.scroller`, if reachable) -> settles B; (2) does `requestAnimationFrame` fire (visibility state, a one-shot rAF) -> settles A; (3) `getEventListeners`-style check or dispatching a manual scroll event on the scroller, then calling `host.refresh()` (windowHost 734) - if rows mount after refresh, the band logic is fine and a read trigger was lost (A/B); if not, measured/layout (C). Also repeat the drop with a real finger to separate synthetic-touch effect.
A jsdom component test reproducing it: mount LoreBookList with >60 rows, trigger the re-key by bumping `sorted` (or reordering), await tick + microtasks + a timer, assert [data-window-key] count > 0; it would need setWindowGeometryForTests so `measured` is real.

## Scratch artifacts
None besides this report.
