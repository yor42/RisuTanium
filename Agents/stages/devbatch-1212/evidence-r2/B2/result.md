STATUS: COMPLETE (3 rows run; verdicts below)

# B2 result (phone 2, SM-N960N, serial 2ac80128013f7ece, own ports 6311 reverse + 6312 CDP forward)
Run folder: C:\Users\yor42\AppData\Local\Temp\devbatch-1212\runs\B2 . Build: RS bench APK (origin/main 71ae287a4) from B1, already installed; apk-readback base_apk_sha256 fcac9361...0290b, match=yes with B1's signed.apk (apk-readback.txt, apk-readback-end.txt). No reinstall, no pm clear, no lease verb.

## Summary
- #1860: PASS (both answers). The in-run cap question appeared over Home; YES resumed the run, NO ended it.
- #296 DV2b: OBSERVED (mid-body drop): failure shown, no half reply applied, request count 1. The system notice (text, silent) was not read, see below.
- #1899: PASS (reply applied, no error with a non-ASCII response header).

## Safety
Every adb/guard call used serial 2ac80128013f7ece: adb-commands.log has 153 lines, 0 lines naming 29f3cde9193f7ece. My copied tools (runs\B2\tools, from A4) were grepped for 29f3cde9193f7ece, 627x and A4 after substitution: no hits. Foreign forwards in `forward --list` (2ac8...:tcp:6310 and 29f3...:tcp:6271) were not touched.

## Setup disclosure (phone 2 was empty: Welcome screen)
Not restored from the scene fixture: that bin has port 6271 baked in, outside my range. Instead through the UI: Skip setup; Settings > Chat Bot > Model > Custom API, URL set to http://127.0.0.1:6311/v1/chat/completions (no key; Response Streaming left unchecked = stream:false); a Utility workspace "Workspace" (New workspace); a task preset "Synthetic task" with model Custom API; Roleplay > Create character gave a blank "?" character with "Chat 1" for the chat rows. Setup input was CDP Input.insertText / DOM value + change events / CDP touch (page input, not OS touch).

## Rows
### #1860 cap question over Home (in-run confirmCap)
Mock: `--tool-call list_files --tool-args {} --usage-tokens 5000 --delay-ms 5000` (log mock-r1860-homeA.log; control run used delay 3000, mock-r1860.log). Cap set in the Utility screen's Token cap field to 1000; workspace "Workspace" and the task preset chosen. Sent "list my files". Round 1 returns a list_files tool call with reported usage 5001 tokens, so the cap is reached before round 2.
- Control (screen open): question "This conversation has used 5,001 tokens, which reaches its limit of 1,000. Yes lets the reply continue. No stops it." with NO/YES shown over the Utility screen (ctl1-confirm-on-utility-screen.png); NO: conversation shows "(stopped)", tool step list_files "stopped", 1 mock POST.
- Over Home, Continue (run1860c.mjs, run1860-home-a.txt): Send (t=0.3 s), Back to Home (t=1.3 s), Home mounted with the run card "list my files / Reply in progress / Stop". At t=5.56 s a role=dialog "Confirm ... used 5,001 tokens, which reaches its limit of 1,000 ... NO YES" appears over Home (r1860-home-a-question.png: dimmed Home with the run card and the Confirm sheet). Tapped YES (touch): the card then showed the list_files step, a second mock POST (messages 4, no tool call, status 200) came about 14 s after the first, the card disappeared; the conversation (r1860-home-a-conv.txt) shows tool step "list_files ran", the reply "[mock-reply] ..." applied, usage "10,002 / 6,001 tokens" (allowance raised by Continue). Evidence: r1860-home-a-after-yes-1s.txt, -8s.txt, r1860-home-a-after-yes.png, mock-r1860-homeA.log.
- Over Home, Stop (run1860-home-b.txt, run1860-home-b-question.png): same sequence, dialog at 5.55 s; tapped NO: card gone, no second POST (log has 1 POST for this send), conversation shows "(stopped)", tool step "list_files stopped", "5,001 / 1,000 tokens" (r1860-home-b-conv.txt, r1860-home-b-after-no-1s.txt, r1860-home-b-after-no.png).
- Attempts superseded: two earlier sends sent nothing because no task preset was chosen (Send disabled; run1860-a.txt, run1860-b.txt, mock log shows no POST). Not a product observation.
- Delete-oldest question: by source it is asked in the pre-run send path (utilityConversation.svelte.ts around the confirmDeleteOldest call, before the run starts), not between tool rounds; I did not drive it and it is not claimed.
- Verdict: PASS for the row text (question over Home; Continue resumes; Stop ends).

### #296 DV2b transport failure mid-body
Setup: Settings > Display & Audio > Others > "Reply notifications" turned ON by a touch on its label (readback true), Streaming off. Mock `--delay-ms 15000 --drop-after-bytes 60` (mock-dv2b.log). Chat "Chat 1" of the blank character.
- Commands: send "dv2b probe" by touch at 15:52:22.4Z (lsend.mjs), then `shell input keyevent KEYCODE_HOME` through the guard at 15:52:23 (launcher on screen, dv2b-hidden.png; visibilityState hidden). Mock: POST at 15:52:23.5Z answered 15 s later, `drop afterBytes 60` logged at 15:52:38.54Z. CDP read while still hidden: page showed an Error modal "Unnamed: Chat 1 / Error: error in request:"Error: error decoding response body: error reading a body from connection: end of file before message length reached"" with OK; the chat held only the user message "dv2b probe" (no assistant reply).
- Return (`am start`, "task brought to the front"): same modal (dv2b-return.png, dv2b-return.txt), still no reply message. 20 s later the mock still had exactly 1 chat POST (no retry).
- Not observed: the Android system notification ("Reply failed", silent) text or presence. The guarded notification line-count form (`dumpsys notification | grep -c`) is a pipe inside a shell string and is outside this brief's allowed forms, so I did not use it, and the shade is off limits. So the "failed notice" is shown only as the in-app Error modal text above.
- Also not shown: that the request was native-owned (armed) rather than page-owned; the error text is a Rust/hyper error (native fetch), but no armed/announce evidence exists.
- Verdict: OBSERVED: mid-body drop gives the failure above, no half reply applied, count 1; system-notice leg NOT VERIFIED. Left as INCONCLUSIVE on the notice text.

### #1899 non-ASCII response header via native HTTP
Mock `--non-ascii-header --delay-ms 1500` (mock-r1899.log). A raw TCP probe of the same mock from the host shows the header `X-Mock-Latin1: caf<0xE9>` (mock-header-probe.txt, decoded as Latin-1 "café"). Same chat as above: sent "nonascii header probe" by touch while visible: the mock logged 1 POST (status 200) and the chat shows the reply "[mock-reply] Hello from the mock endpoint. ..." with no Error modal (r1899-after.txt, r1899-after.png). The path is the app's normal send on Android (the error text of DV2b is a native reqwest/hyper error, so this is the native HTTP path; it is not the CDP plain-fetch path, which I never used).
- Verdict: PASS (request succeeded, reply applied, header did not fail it).

## Other disclosures
1. Guard forms used beyond the template short list, all on my serial: getprop ro.product.model, pm list packages -3, forward --no-rebind tcp:6312 localabstract:webview_devtools_remote_<pid>, forward --remove/--list, reverse tcp:6311, reverse --remove/--list, am force-stop, am start -n .../.MainActivity, pidof, input keyevent KEYCODE_HOME, exec-out screencap, net-status, apk-readback. No exit 89/97 and no refusal.
2. App state changed through the UI and left: Custom API model + URL to 127.0.0.1:6311, Utility workspace, task preset "Synthetic task", three Utility conversations, the blank character with Chat 1 (messages "dv2b probe", "nonascii header probe", one mock reply). "Reply notifications" was turned ON for DV2b and set back OFF (readback false). Welcome screen was skipped.
3. The first cold start (cold.ps1) printed `adb.exe: error: listener 'tcp:6312' not found` for the initial `forward --remove` (nothing to remove).
4. Mocks: pids 39424, 41408, 50068, 11512 (pids.txt); the last was stopped by me and verified gone; the earlier ones were replaced through mk.mjs (mock.pid) and are not alive.

## End state
- reverse --list: empty after `reverse --remove tcp:6311` (reverse list read back empty). forward: my tcp:6312 removed; remaining `2ac80128013f7ece tcp:6310` existed before my run (not mine, untouched) and a phone-1 forward line (not touched).
- net-status end: wifi_enabled=off associated=no validated=no (net-end.txt); also read at start and before the cold launch.
- Census: census-start.txt vs census-end.txt, Compare-Object count 0.
- apk-readback end: match=yes (apk-readback-end.txt). App installed, on the chat screen. Mock killed.
