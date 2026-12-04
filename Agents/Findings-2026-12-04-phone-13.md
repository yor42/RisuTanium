# Findings: phone 13, the five owed Note 9 rows of #1264 (Utility hardening), NORMAL build

Date 2026-12-04. Session: phone-13 (orchestrator; three `device-runner` dispatches d0, d1, d2, one at a time on phone 1, observations only). Refs #1264 only (already closed; no closing keyword). No application code changed.
Raw files stay in `%TEMP%\risu-phone-13\` (not committed): runner results `p13-d0-result.md`, `p13-d1-result.md`, `p13-d2-result.md`, the briefs `common-phone.txt` and `brief-p13-d0..d2.txt`, the guard log `run\adb-commands.log`, start and end census in `run\`, the mock and its scripts in `mock\`, runner scratch folders `p13-d0\`..`p13-d2\` (timelines, mock logs, TalkBack speech and trail files), screenshots in `shots\`. Screenshots are not committed.

Judgement scale: PASS (the row's own clause was observed to hold), FAIL, NOT OBSERVED or OWED (a clause the run could not capture), with the reason. Runners recorded observations only; every judgement is the orchestrator's.

## 1. Build, device, lease

| Item | Value |
|---|---|
| Source | origin/main `215978d8f6988371c3fb3a2f102b87515a07322c` (contains #1274, the Utility hardening), built in a scratch detached worktree under `%TEMP%\risu-b715\p13-apk` (`node_modules` junction, gitignored generated Android files copied in); no existing APK of this commit existed, so none was reused |
| Build | `build-apk.ps1 -Kind release` (NORMAL): `commit.head` as above, `dirty: false`, verdict pass |
| sha256 unsigned | `74F1196718AE5E6E62997CC0B7563A76866835BCA758B34E88884A84A31C9743` |
| sha256 signed (persistent test key `69c387cd...a29aaf`, `sign-install.ps1`; a TEST build, never the release key) | `38A8B2F0B54F75B6F2A36A0BABCBD060C31DBF9868A3EEABDACA2F663F585A36` |
| Provenance note | `sign-outesult.json` records `commit.dirty: true` (the build result says false); the scratch tree is the only tree involved and no source was copied in |
| Install | `sign-install.ps1` installed it; helper `start` re-installed with the signed APK and hash: guard log `apk-readback ... base_apk_sha256=38a8b2f0... match=yes` |
| Device | phone 1, SM-N960N, serial `29f3cde9193f7ece`, Android 10, viewport 411x773 CSS px, DPR 2.625, system language Korean (the app UI was Korean throughout); 360 px rows used a CDP metrics override (360x740), cleared and read back as 411x773 |
| Leases | `p13-build` (android-build, taken first, released when the build finished and before any phone work); `p13-phone` (`lease-acquire --pool note9` granted phone 1, ports 6270-6309, an accounted-for phone; renewed by a background loop). Helper `end` released it with `--clean` (`needsReset false`) |
| Network | `net-status` `wifi_enabled=off associated=no validated=no` at the start, at each runner's start and end and after cleanup; `reverse --list` empty at the end |
| Thermal | battery 29.3 C at start, 29.6 C at the last read; the 38 C wait and 40 C stop were never reached (readings between rows were not taken by d0 and d1) |
| Mock | `mock-tools.mjs` (a scratch copy of phone 12's scripted OpenAI-style endpoint), 127.0.0.1:6251 via `adb reverse`, scripts `s-approval` (edit_file with a 211-character unbroken path and 744-character unbroken `new_text`, then write_file with `dir/` plus the same path, then a text reply), `s-err` (read_file of a missing file, forever), `s-rounds` (list_files, forever), `s-text` (one text reply), `s-tb` (list_files, read_file of a missing file, final text) |
| Heavy-job slot | slot A taken for the APK build and removed after it |

## 2. Deviations (named)

1. The runners were registered as `device-runner`.
2. The Custom API endpoint was set through Connections, "Reverse proxy" (name `P13 Mock`, URL `http://127.0.0.1:6251/v1/chat/completions`, throwaway key text `P13-throwaway`); the form showed no format selector, so the format was not set by the runner. The mock received `POST /v1/chat/completions` and the app executed the mock's tool calls, which shows the OpenAI-style wire shape was accepted.
3. Form fields, the preset and workspace selects, the message box and the workspace re-pick after each "New conversation" were set by DOM value plus `input` or `change` events over CDP, not by native taps or IME. Buttons were tapped with `adb input tap` or CDP touch (d0, d1) and, with TalkBack on (d2), only through `tbdriver` gestures. Native selects were never opened.
4. The preset (P13-Utility, model "Custom API", default temperature and maximum tokens, instructions "Be brief.") and an EMPTY workspace (P13-WS) were created through the app's own UI. No file was added to the workspace, so the `edit_file` call of row 1 failed in the tool (missing file) after Allow once; that is the expected consequence of an empty workspace and not a finding.
5. d0 took no start battery reading; d0 and d1 took none between rows. No reading came near a threshold.
6. Incidents with no state effect: d0 sent one guard call with no adb verb (no device action); d1 sent one CDP touch at CSS (0,0) and one guard call without `--serial` (refused, nothing sent); d2 started a read-only CDP poller as a hidden process (it exited by itself after 150 s). d2 kept the lease alive only by the orchestrator's renewer.
7. The adb server's `forward --list` printed phone 2's forwards during d1 and d2 (another session holds phone 2, holder `t931`); phone 2 was never addressed.
8. The scratch APK worktree was removed after its `node_modules` junction was removed non-recursively; the `libalib.so` link lived inside the removed tree and the shared `node_modules` is intact (checked).
8b. Disclosed by the runners and not otherwise used: d0's mock background task reported "failed, exit 127" when stopped (not investigated); `lease-status` showed the holder as "phone-13" with reason "released-unchecked" during d1; d2 did not re-check the lease after 01:03Z and took a last screenshot (p13-d2-09) that was not viewed; d0 did not measure the new_text box's vertical scrollbar and its probe, searching by the old label, found no aria-expanded on the "간략히 보기" button (a probe artifact; the source sets aria-expanded).
9. d2's brief said the third mock reply (text) would arrive after Deny. The `s-approval` script puts a second approval (write_file) before the text reply, so after Deny a second dialog appeared; that is the script, not an app behaviour. d2 stopped there and the dialog was still open at hand-back.

## 3. Rows

Starting state of every row: first-run profile after `pm clear` ("No saved data" OK, "Skip setup"), no characters.

### Row 1 (#1264 owed row 1): approval dialog at 360 px with a long unbroken path and a long edit replacement (d0)
- Dialog 1 (`edit_file`, 211-character path, 744-character `new_text`). At the real 411 px viewport: `scrollWidth` 411 = `clientWidth` 411; dialog rect [0,90,411,684]; buttons "한 번만 허용" (Allow once) [19,610,376,44], "이 워크스페이스에서 이 도구 항상 허용" [19,662,376,44], "거부" (Deny) [19,714,376,44], expand "모두 보기" [19,155,69,44]; every one inside the viewport and hit-testable (`elementFromPoint` returned it). The action line shows the clipped path and the 744-character replacement wraps (break-word); the probe found no element wider than its box.
- At 360 px (override, read back 360): document 360/360, dialog 358/358; Allow once [19,576,325,44], Always [19,628,325,44], Deny [19,680,325,44], expand [19,138,69,44]; all in view and hit-testable. Expanded ("간략히 보기"): document and dialog widths unchanged, buttons still in view and hit-testable. Collapsed again.
- Dialog 2 (`write_file`, `dir/` plus the long path) at 360 px: same rects and widths; no horizontal overflow.
- Allow once (adb tap) ran the tool: step "edit_file 실패" (empty workspace). Deny (CDP touch) on dialog 2: step "write_file 거부됨", then the third mock reply "[mock-reply] Approval rows done." appeared; the dialog closed.
- The brief's English strings do not appear on screen (Korean UI); the labels above are the Korean ones.
- JUDGEMENT: **PASS** (no horizontal scroll, all four controls fully visible and reachable at 360 and 411 px (collapsed at both; expanded read at 360 px on dialog 1 only; dialog 2 read at 360 px only), for a long unbroken path and a long unbroken replacement). The details region's own attributes were not probed in d0; row 3 covers its accessibility behaviour, and the source declares `role="region"`, `tabindex="0"` and an `aria-label` of `toolApprovalDetails`.

### Row 2: TalkBack announcements of a Utility run (d2, `tbdriver`, TalkBack on, speech captured by the capture TTS)
- Reached "보내기" (Send) by 14 `next` gestures, activated with `tb.mjs activate`.
- Success run (`s-tb`: list_files, read_file of a missing file, final text). Speech after activation: "Webview"; "응답 진행 중, 상태" (Reply in progress, status); "서비스, 작업 중…"; "[mock-reply] Final reply from the mock., 상태". The final reply was spoken once. No tool-step utterance ("응답 진행 중: n: <tool> <outcome>") was captured. All three mock requests (and so the whole run) took under 0.2 s, because the mock answers at once; no CDP live-region timeline was running for this run.
- Failure run (`s-err`, five failing read_file calls): speech after activation "Webview"; "실패: 모델의 도구 호출이 5번 연속 실패하여 응답을 중단했습니다., 알림" (the error-cap sentence, role alert), spoken once. No "응답 진행 중" utterance was captured in this run. A 300 ms read-only DOM poll saw the live region read "응답 진행 중: 1: read_file 실패" once, then empty with Continue shown (the five requests ended within about 0.19 s (d1's mock log: 00:26:53.918 to 00:26:54.105; d1's own result says 0.13 s, the log disagrees)).
- JUDGEMENT: **PARTIAL**. PASS: the final reply is announced once; a failure is announced once, as an alert, and the live region does not repeat it; the start announcement "Reply in progress" was spoken in the success run. NOT OBSERVED: the per-tool-step announcements, and the start announcement in the failure run. Both are plausibly artifacts of the mock answering within tens of ms per round (a polite live region coalesces text that changes faster than the screen reader speaks), but that is not shown. OWED: rerun with a mock that delays each reply (the mock has `delayMs` per step) so each step stays on screen for a few seconds, and compare with the DOM timeline.

### Row 3: TalkBack on the approval dialog (d2)
- Dialog reached after activating Send. `tb.mjs focus` read an `android.app.AlertDialog`. The tree (`tb.mjs tree`, no UI dump) listed: a TextView with the title, Button "모두 보기", a View with no text and no description at [47,614,1036,1632] (the details region, `clickable false`), and the three buttons. No node carried "도구 호출 상세 정보" (the Korean `toolApprovalDetails`).
- Swipe order and speech: 1 title ("이 도구 호출을 허용하시겠습니까?, 제목 2"); 2 expand button ("접힘, 모두 보기, 버튼": the collapsed state is spoken); 3 the details region ("지역", region, no name); 4 "한 번만 허용, 버튼"; 5 "이 워크스페이스에서 이 도구 항상 허용, 버튼"; 6 "거부, 버튼".
- Expand and collapse by activation: the button label changed to "간략히 보기" and back, but no speech followed either activation. After Deny the dialog was re-announced as a whole, and that text did contain the name ("... 모두 보기 도구 호출 상세 정보 한 번만 허용 ..."), so the label reaches TalkBack as part of the dialog's content, but not as the name of the region's own focus stop.
- JUDGEMENT: **FAIL on the named clause, on this device and TalkBack build, one run**: the approval body is reachable and is a focus stop (focusable PASS), but it is spoken as "지역" without the name "Details of the tool call" when focused by swipe, and its tree node carries no text or description. **PASS** for the expand button reporting its collapsed state on focus ("접힘"). The expanded state was not spoken when the button was activated (the label changed instead). Confidence: the Samsung Voice Assistant fork and the `tbdriver` companion (a second accessibility service with `typeAllMask`, README "Known limits") were both present, with no unassisted control run; a different TalkBack may read `role="region"` plus `aria-label` as a named landmark. This is a defect candidate for the maintainer, not a fix to make here.

### Row 4 (#1264 owed row 4): the consecutive-error cap, then Continue (d1)
- `s-err`, workspace P13-WS, message "go". The mock log holds exactly 5 chat requests (first `lastRole` user, then four tool). The turn ended with the failed text "실패: 모델의 도구 호출이 5번 연속 실패하여 응답을 중단했습니다." (the new `errorCapped` text), five steps "read_file 실패 missing-p13.txt" in the step list, and an enabled Continue button "계속" (rect [28.8,563.8,62,44]). No further request was sent while the failed turn stood (75 s observed).
- Continue with the mock switched to `s-text`: the old failed pair and the step list were gone, the live region read "응답 진행 중" and then "[mock-reply] Fresh run reply from the mock.", the turns list read "go" and that reply, the Continue button was gone, and the mock log shows one request with the same user message (`lastRole` user, two messages).
- JUDGEMENT: **PASS** (the run stops at the fifth consecutive error with the new text, makes no sixth call, and Continue starts a fresh run that replaces the failed turn).

### Row 5 (#1264 owed row 5): Continue after the round cap (d1)
- `s-rounds` (a successful list_files call every round), workspace P13-WS, message "go". The mock log holds 26 chat requests (one user, 25 tool): 25 tool rounds ran, then the run stopped with "실패: 모델이 한 번의 응답에서 도구를 25회 연속 호출하여(허용 최대치) 응답이 중단되었습니다.", 25 "list_files 실행됨" steps, and an enabled Continue button.
- Continue with the mock on `s-text`: fresh run as in row 4 (steps emptied, one request, the reply "[mock-reply] Fresh run reply from the mock.", Continue gone).
- JUDGEMENT: **PASS** (Continue after the round cap starts a fresh run). Together with row 4 this covers "Continue after both caps".

## 4. Defects and owed

| Item | State |
|---|---|
| Approval body name not spoken at its focus stop; node has no text or description (row 3) | Defect candidate, one run on the Samsung fork with the companion present. Unassisted control and a second TalkBack build owed; the maintainer decides whether it needs a ticket |
| Per-step announcements not observed (row 2) | OWED, rerun with a delayed mock; not a defect on this evidence |
| Expanded or collapsed state not spoken on activation (row 3) | Observation only; the collapsed state is spoken on focus |
| Details region attributes via DOM at 411 px | Not probed on the device (source reading only) |

## 5. Cleanup and what is installed

- After the last dispatch the orchestrator ran `pm clear io.github.yor42.risutanium` through the guard (synthetic profile; this removes the preset P13-Utility, workspace P13-WS and connection `P13 Mock`), read `reverse --list` (empty) and `net-status` (`wifi_enabled=off associated=no validated=no`), and ran helper `end` with the same run folder as `start`: `needsReset false`, census clean, lease released clean.
- TalkBack was turned off by `session.ps1 -Action off`; the read-back (`enabled_accessibility_services` null, `accessibility_enabled` 0, `tts_default_synth` null) equals the values read before. Every mock was stopped by its own PID; forwards and reverses were removed by exact name.
- Installed on phone 1 now: the test-signed NORMAL build of `215978d8f` (`38A8B2F0...`) with a fresh, empty first-run profile; `io.github.yor42.tbdriver` is still installed (a standing package). Phone 2 was not used by this session.
- Ticket sessions cannot enable Auto-fix; none was enabled.
