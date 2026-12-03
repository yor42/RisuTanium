# Findings: phone 9, the owed Note 9 rows of the Iris persona stage (#1244, merged as #1252), NORMAL build

Date 2026-12-03. Session: phone-9-persona (phone device session 9; orchestrator, three `sonnet-coder` device runners g1, g2, g3, one at a time on phone 1, observations only). Refs #1208. No closing keyword: #1244 is closed and is not referenced with a keyword. No application code changed.
Raw files stay in `%TEMP%\risu-phone-9\` (not committed): runner results `g1-result.md`, `g2-result.md`, `g3-result.md`, the briefs `common-phone.txt` and `rows-g1..g3.txt`, the guard log `run\adb-commands.log`, the start and end census in `run\`, the mock (`mock\mock-persona.mjs`, `mock\script.json`, logs `mock\mock-g1.log` and `mock\mock.log`), `g2\heads.txt`. Screenshots are in `%TEMP%\risu-phone-9\shots\` (prefixes `g1-` 01..24, `g2-` 01..19, `g3-` 01..39); none are committed.

Judgement scale: PASS (the row's own clause was observed to hold), FAIL, NOT RUN (with the reason), OWED (a feel or untested clause). The runners recorded observations only; every judgement is the orchestrator's.

## Build, device, lease

| Item | Value |
|---|---|
| Source | origin/main `2f5775f52e4e46709fa61453f179eb8ce61bf398` (merge of #1252), built in a scratch detached worktree under `%TEMP%` (`node_modules` junction, gitignored generated Android files copied in; removed after the run) |
| Build | `build-apk.ps1 -Kind release`: `commit.head` as above, verdict pass; `git diff --ignore-cr-at-eol` empty after build and signing (`git status` listed `AndroidManifest.xml` and `gradlew` as modified, line-ending only, which is why `sign-install` reports `dirty: true`) |
| sha256 unsigned | `027131CBAB373050B910B4D8031EB141E7F2775E532ABF2B0EE727F5282807E0` |
| sha256 signed (test key `69c387cd...29aaf`, `sign-install.ps1`; a TEST build, not the release key) | `77FD5D33E8FAA87248602003509C199C3611AC0C0F1878B28738D1995B361959` |
| Install | guard log `apk-readback ... base_apk_sha256=77fd5d33... match=yes` (helper `start` with the signed APK and hash) |
| Device | phone 1, SM-N960N, serial `29f3cde9193f7ece`, Android 10, viewport 411x773 CSS px, DPR 2.625 |
| Leases | `p9-build` (android-build, released after the unsigned APK hash was recorded and before signing: signing and install take no build slot), `p9-phone` (phone 1, ports 6270-6309, renewed by a background renewer) |
| Reset | helper `start` (no reset owed, the phone kept the phase-8 synthetic data; `resetDone false`) and helper `end` with the same run folder: `needsReset false`, census clean |
| Network | `net-status` `wifi_enabled=off associated=no validated=no` at the start and end of every dispatch and after helper `end`; `reverse --list` empty at the end |
| Thermal | battery 30.4 C (orchestrator read at helper `start`), then 30.5 to 30.9 C in the runner results, level 100, USB powered; no thermal stop |
| Mock | `mock-persona.mjs` (a scratch copy of the phase-8 `mock-tools.mjs` plus per-request `sysHead` (first 300 chars of the system message), `sysLen`, `voiceSha` and `rulesSha` of the text before and from `<Situation>`), 127.0.0.1:6251 via `adb reverse`, Custom API as the sub (auxiliary) model with the throwaway key text `P9-throwaway`; never a real provider |

## Deviations (named)

1. The runners were registered as `sonnet-coder` (the policy's device role for UI-reading rows).
2. The build script and `sign-install.ps1` ran from the main checkout's `Agents/Tools/device/` (older checkout), with `-RepoRoot` pointing at the scratch worktree of `2f5775f52`.
3. The mock was restarted once between g1 and g2 to add a `PROPB` step (the g1 Discard leg had no card; see 8); g1's log is `mock-g1.log`, the rest is `mock.log`.
4. g1's second `PROPA` produced no card, so the Discard leg ran in g2 (C2) and again in g3 with `PROPB`.
5. In g3 the first "SLOW p9 ko typing" got the generic mock reply (mock log step 3, no delay; cause not investigated), so the typing line was read from a repeat send; "PROPA ko" gave no card (the stored description already equalled the proposal), so a `PROPB ko` card was read.
6. Select changes: g1 and g2 chose options with a real adb tap on the native popup; g3 used `select.value` plus a `change` event for the persona (to Iris) and the language selects (said so in its result).
7. The handoff names 360 px; the rows ran at the real 411 px viewport, with a 360 px override only for one card screenshot (g1-21). The layout clauses at 360 px are therefore not covered here (the known #1250 items are separate).
8. Orchestrator-observed items with no runner file behind them: the build and lease timings, the line-ending-only `git status` entries, and the mock restart (done to add a `PROPB` step so a Discard could be run).
9. Incidents with no state effect: g1 sent one KEYCODE_BACK that closed the sheet (reopened, history intact); g2's adb tap landed near "Delete all Iris conversations" before the popup rendered (no dialog, history intact); g3 set the sub model to "Kobold" by a mis-tap for about a minute and corrected it (read back).

## Rows

Starting state (read by g1): Iris assistant OFF, New chat screen OFF, persona select absent, main model Anthropic Claude 4.6 Sonnet, sub model Google Cloud Gemini Flash 3 Preview, UI language en, character P8-Iris description "P8-Iris is a synthetic test character." (38 characters).

### Setting rows (S1, S1b)

- With Iris assistant OFF "Assistant personality" is absent (`body.innerText` has no such text). With it ON the select sits directly under the Iris toggle row (DOM order: toggle row, label "Assistant personality", select, "Delete all Iris conversations" button). Options `iris` = "Iris", `plain` = "Plain assistant"; the value read "iris" while the stored field was absent. A native-popup tap on "Plain assistant" read back `plain`; turning Iris OFF removed the select again and ON again kept `plain`. g1-06..12.
- S1b: the select has no help (?) button or hint on this screen. The hint key `settingsShellInputIrisPersonaHint` is attached to the new Settings screen row (`inputShellSettingsData.ts`), which was OFF on this phone and was not enabled. Not seen: NOT RUN for the hint text; OWED if the maintainer wants the new Settings screen checked.
- JUDGEMENT S1: PASS (present in both modes, absent while Iris is off, both options, value kept).

### Plain sheet (S2) and soft keyboard (S3), real 411 px

- Handle `[data-part=chat-iris-handle]`: `aria-label` and `title` "Open assistant" (the tooltip is only readable as the attribute on a touch phone). Sheet: header "Assistant", model line "Model: Custom API", intro "Hi, I'm the assistant. Ask me about the open character or about the app.", tip "In RisuTanium, the assistant reads the open character and its current chat to help you edit it. It can suggest changes to some fields, and nothing changes until you tap Apply." (identical to en.ts), buttons Reset, Close, Send; no Novel button, no img, no element naming Iris. Speaker labels "You" and "Assistant". Typing line "Assistant is typing" (read 2 s after sending a SLOW message). g1-14..18.
- JUDGEMENT S2: PASS (header, intro, tip, handle label and typing text neutral; no Iris text; novel button absent).
- S3 keyboard: `visualViewport.height` 773.7 to 485.3, composer rect bottom 477.3 above the keyboard top, header on screen. The newest line (rect 407.6 to 448.3) sat partly below the list bottom 411.0 and behind the composer; this is the known #1250 "list not re-pinned" defect, not re-reported. JUDGEMENT S3: PASS for composer above the keyboard and header reachable; the newest-line clause is the known #1250 defect. g1-19.

### Proposal card (C1, C2)

- Plain card (g1-20, g2-17): title "Assistant suggests changes to P8-Iris"; row "Description"; "Before: 38 characters, 1 lines. After: 48 characters, 1 lines."; Before and After blocks; Apply and Discard. The only visible strings containing "Iris" are the character name P8-Iris and the user's own typed words.
- Apply: the outcome line read "Applied. To undo it, turn on Studio in Settings > Display & Audio and open History." and a Note "Applied to P8-Iris: Description"; neither names Iris. Known phase-8 finding 4 (the Studio switch lives under Accessibility) still holds on this build; not re-reported.
- Discard (C2, g2-17/18): the card disappeared and a Note "Discarded the suggestion for P8-Iris: Description" appeared.
- A second proposal whose After equals the stored description produced no card (g1 "PROPA again", g3 "PROPA ko"). Inference, not source-checked: no card for an unchanged field.
- JUDGEMENT C1: PASS (card title and the neutral messages, Apply and Discard). The card look at 360 px (g1-21) has its buttons cut off by the composer area at that scroll position; this is the known #1250 family, only noted.

### Mode switch with an existing history (W1, W2, W3) and the prompt head

- W1 (plain to Iris with 10 stored lines): every earlier line kept its text; the speaker label of every assistant row, including the intro and the old plain replies, rendered "Iris" in Iris mode (and "Assistant" for the two Iris-mode replies after switching back to plain, W2). That matches the handoff (stored speaker `Iris`, label mapped at render only). The intro and tip stayed the plain wording after the switch (the intro keeps the voice of the mode when it was built). New replies in Iris mode read "Iris / [mock-reply] ..." and the typing line "Iris is typing"; the handle read "Open Iris", header "Iris", Novel view button present. JUDGEMENT W1: PASS against MC-7030 as the handoff states it (text untouched, label by the mode in force). Whether the maintainer wants old plain lines to read "Iris" after a switch is a product feel point: OWED.
- W2: in Iris mode "Novel view" opened the novel skin (sprite img alt "Iris" 206x480, name tag, "Log", input, "Chat view" and "Close"; soft keyboard up). Left open (stored novel view), two Back presses closed it; after switching to Plain assistant the reopened sheet was the plain sheet: header "Assistant", Reset/Close/Send only, no Novel or Chat view button, no img on the page, no `[data-part]` with novel or sprite. JUDGEMENT W2: PASS (also from a stored novel view). In g3 the Iris-mode sheet reopened straight into the novel skin because the view was remembered.
- W3 (reply uses the mode in force when sent): NOT RUN as specified. Switching modes needs the settings page, which needs the sheet closed, and closing the sheet during a running reply dropped the exchange (the line "SLOW p9 midswitch" and its reply were not in the sheet afterwards, as in phase 8 I1-3). What was observed: that request, sent in plain mode, carried the plain voice (`voiceSha e71dd1231e555a2e`). The mode never changed during the hold, so the reply-label question is unanswered. OWED only if a route to switch without closing the sheet exists.
- Prompt heads (mock log, system message; first 300 chars are app text with a synthetic character):

| Mode | sysLen | voiceSha (before `<Situation>`) | rulesSha (from `<Situation>`) | first 300 chars |
|---|---|---|---|---|
| Plain | 1963 | `e71dd1231e555a2e` | `63d9790b2aa8b020` | "You are the assistant built into RisuTanium. You help the user understand the app and build and edit characters. / <Response Guidelines> / Be friendly, accurate and concise. Say so plainly when you are not sure. / Answer in the language the user writes in. / Do not role-play, do not take a name or a backs" |
| Iris | 4248 | `f98bda7f9c603840` | `63d9790b2aa8b020` | "You are Iris. / <IRIS_INFO> / <Name> Iris Enris </Name> <Nickname> Airisu (But uses Iris more often) </Nickname> <On other languages> ... Korean: ... </On other languages> <Age> Unknown, appears to be in her" |

  The voice block differs (hash and length) and the rules block is identical across modes (same hash). The earlier plain lines were sent in the Iris request history (10 and 12 messages), as the handoff's known limitation says. All requests carried 10 tools. JUDGEMENT: PASS.

### Korean wording (K1; observations only, wording is the maintainer's)

UI language set to 한국어 (Settings > Language), strings change after closing settings. Persona select label "도우미 성격", options "Iris" and "일반 도우미"; no hint on the old Settings screen. Plain handle "도우미 열기" (aria-label and title); plain sheet header "도우미", model line "모델: Custom API", buttons "초기화", "닫기", "전송", placeholder "메시지를 입력하세요…", typing "도우미가 입력 중" with stop button "중지"; assistant speaker label "도우미"; card title "도우미가 P8-Iris의 변경을 제안해요", row "설명", count line "이전: 48자, 1줄. 이후: 48자, 1줄.", block labels "이전" and "이후", buttons "적용" and "버리기", Discard Note "P8-Iris의 제안을 버렸어요: 설명". Iris mode: handle "Iris 열기", header "Iris", buttons "소설 보기", "채팅 보기", "로그" (title "기록 보기 (L)"), toggle row "Iris 도우미", delete button "Iris 대화 모두 삭제". Observations: the intro line and the tip read English ("Hi, I'm the assistant..." and the tip) in Korean mode in both personas, and the stored Notes "Applied to ..." and "Discarded ..." created in English stayed English (stored text, not re-translated); the labels "You" and "Note" stayed English on stored rows. Whether a newly opened conversation in Korean builds a Korean intro was not tested (the P8-Iris bucket was already stored): OWED.

## Defects and findings (not fixed here)

1. Persona hint not visible on the old Settings screen: the "Assistant personality" row has no hint or help there (the hint key shows only on the new Settings screen, not checked). Possibly by design; the maintainer decides.
2. The stored intro and tip stay in the language and voice they were stored in (English plain wording under Korean UI and after a switch to Iris). The handoff says the intro keeps its voice (MC-7030); the language part is new information.
3. After a switch, old assistant lines re-label to the current mode's name (plain lines read "Iris" in Iris mode and the reverse). Matches the handoff's label-at-render rule; a product feel point.
4. Closing the sheet while a reply is running discards that exchange (also seen in phase 8 I1-3), which makes "switch mode mid-reply" untestable on the phone.
5. A proposal whose After equals the stored value produces no card and no Note (inference).
6. Known and not re-reported: #1250 layout items (newest line behind the composer with the keyboard up, handle drawn over the sheet, 360 px card buttons under the composer); the Studio-off Apply outcome naming Settings > Display & Audio.

## Owed rows left

- The persona hint text on the new Settings screen (S1b).
- W3 (a mode switch during a running reply), if a route exists.
- A conversation opened fresh under the Korean UI (does the intro come out Korean?).
- Maintainer feel: plain sheet and card look, relabelling of old lines after a switch, Korean strings.

## Housekeeping

- Installed on phone 1: the test-signed release build of `2f5775f52` (signed hash above). Helper `end` ran with the same run folder as `start`: `needsReset false`, census clean, lease released. The scratch APK worktree was removed.
- Settings restored and read back by g3: Iris assistant OFF, New chat screen OFF, sub model Google Cloud Gemini Flash 3 Preview (the "show deprecated" box was turned on to reach it and back off, read false), Custom API URL emptied, request model back to `claude-sonnet-4-6`, the key `P9-throwaway` removed (chips read "No key"), UI language en, P8-Iris description back to the 38-character original (read back after reopening the Character tab).
- Not restorable through the UI: the persona stored value is now an explicit `iris` where it started absent (both read as Iris); the P8-Iris Iris conversation still holds the lines sent in this run (no "Delete all Iris conversations" was used), including the Notes from Apply and Discard; the one Apply in g1 changed the description to "...P9-EDIT-A" before g3 restored it.
- Auto-fix cannot be enabled from a ticket session.
