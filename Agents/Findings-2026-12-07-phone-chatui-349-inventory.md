STATUS: COMPLETE with caveats (see Summary). Read-only investigation, no repository file written.

# #349 Phone chat UI: inventory of owed device rows (#185 #186 #187 #208 #158 #205 #210 #176, plus #1466/#1484)

Date 2026-12-07. Source tree read: worktree C:\Projects\RisuAI\.claude\worktrees\349-phone-chatui (branch claude/349-phone-chatui, 5c6e63327, 7 commits BEHIND origin/main bd6a9193a). `git diff --stat 5c6e63327 bd6a9193a -- src` touches only 7 files (chatRowInertKeys.ts/.test, chatSurface.svelte.ts/.test, chatSurface.visitMarks test, plugins/displayHandlerProbe.ts, plugins.svelte.ts: the #1484 change). Every other cited source is identical on origin/main. File:line cites are from the worktree.

## Summary (read this first)

1. **The tracker's row mapping is wrong for #185.** MC-1613 "D11-D15, M3" are NOT chat-sheet rows. In `r3\device-rows-final.md` D11-D15 are the W4 reduced-motion/low-power commit-fade and spring rows (belong to #186 swipe and #158 low power). The sheet drag-down rows are S1-S6 (CHORE-726's own list, in `brief-cloudui-device.md`). MC-1613 itself says only "Device rows D11-D15, M3 and the editor-chrome rows are still owed" (Maintainer-Context.md:27727, written before the r3 finger session ran).
2. **Most rows were already run on a Note 9 (phone 2) on 2026-11-12/13/14, with verdicts recorded only OFF-REPO** (`%TEMP%\risu-b715\b66\tickets\...`), never copied to #349 or to Agents/. The tracker body and the #349 comments carry none of them. Summary of what is answered (details per row below):
   - #186/#158 D11, D12, D13 (taps, armed pull), D14, M3: PASS (r3 finger session, main f4dfdc1dd / 2fd6a7990). D15 skipped by MC-1615. D13 first-message-alternatives leg NOT RUN.
   - #187 DV1a, DV1b, DV2, DV4, DV5, DV6: PASS (2026-11-13). **DV3 (keyboard) was never answered.**
   - #208 DV4 recheck (DV-R1..R3): PASS 2026-11-13 on e9ffc7972.
   - #185 S1-S5: PASS (S1 flick needed two remediation rounds; final S1 and S5 PASS on the maintainer's finger run, 998e00e5a). S6 TalkBack proxy only.
   - #176 7f (stale-click guard): partly run 2026-11-01 (double-tap guard PASS, n=1; "row changed between render and click" race NOT REACHED). 7e restart persistence PASS by report.
   - #1466 rows 1, 2 (and zoom/line height of #1484): PASS on Note 9 phone 1, 2026-12-07 (MC-8913). **Row 4 reasoningEffort NOT RUN: no Reasoning Effort control renders for the preset's model.**
3. **Truly unanswered rows (by evidence found):** #205 D1-D7 (none run; only the pre-fix trace exists); #187 DV3; #158 M2, M5 (real TalkBack), M6; #185 S6 real TalkBack and any post-CHORE-735 re-check; #186 W5, W6 real TalkBack, D13 first-message leg; #210 the maintainer-sheet and not-covered rows (list in section 7); #176 D-B1 and the "upgrade" half; #1466 reasoningEffort (needs a different model; recipe in section 9).
4. "Findings-2026-12-04-phone-batch-b.md:89" says none of the phone-chat rows ran on 2026-12-04: CONFIRMED (line 89 names #185, #186, #187, #208, #158, #205, #210, #176 among rows "not run"). No later Findings/stages/mc file answers any of them either (search scope below). The only later answer is Agents/mc/1484.md MC-8913 (#1466).
5. Runner caveat: the 2026-11 sessions used the guard r11/r12 and the maintainer's real finger for message gestures because `adb input swipe` reports `pointerType ''` and the message pointer handlers ignore it (result-cloudui.md W-row note; phone1/verify/result.md haptics note). Since 2026-11-15 agents have run touch rows on the Note 9 with CDP `Input.dispatchTouchEvent` (pointerType touch). Lane A's recorded caveat (MC-1669 results): CDP multi-touch is synthetic; a PASS shows pointer logic, not OS touch delivery.

## Search scope (what I grepped, and what that proves)

- Repo (main checkout C:\Projects\RisuAI, same Agents/ as the worktree except mc/1484.md which is newer): all of `Agents/` (Maintainer-Context.md, Decision-Index.md, Roadmap.md, Live-State, Lanes/**, Handoffs/** incl. archive/, Archive/**, Reports/**, Tools/**, device-briefs/, stages/**, mc/*.md, Findings-*.md, Device-Queue-2026-11-30.md), `docs/**`; terms: row ids (D11, DV1a, D-B1, 7f), MC-1613, CHORE-585/637/726/727/732/742/744, NEW-478-device, issue numbers. 85 Findings-*.md files listed (2026-11-27 to 2026-12-07).
- GitHub: `gh issue view` for #349 (body + 3 comments pages), #185 #186 #187 #208 #158 #205 #210 #176 #1466 #1484; `gh pr view` 135, 1482, 1498. No source issue carries row text (each says "run the owed phone checks").
- Off-repo scratch under `C:\Users\yor42\AppData\Local\Temp\risu-b715` (978 entries; I read targeted folders only: `b66\tickets\lanec\cloudui\**`, `...\lanec\c732-composer`, `...\lanec\c742`, `...\laneb\build-63d5\rows`, `b61\stalled\q2144\c637`, `devbatch31`, `devbatch32\p1c`, `1484\n9\run3`). These files are NOT in the repository; they may be pruned. Zero matches for "CHORE-637 post-fix D1-D7" anywhere I looked is a result, not proof of absence in unread folders.
- NOT FOUND (flagged below): the tracker's exact text "restart or upgrade with alternates present (D-B1)" and any single enumerated list of #210's owed phone rows.

## Group A: sheet drag-down (#185), swipe peek / rings (#186), low power / reduced motion (#158)

### A0. Row-id mapping (verified)

| Tracker wording | What the ids really are | Source |
|---|---|---|
| #185 "MC-1613 rows D11-D15, M3" | NOT sheet rows. Sheet rows are S1-S6 | `...\cloudui\brief-cloudui-device.md` rows S1-S6 (source 726) |
| #186 "(same MC-1613 rows)" | W1-W6 (source 727); D11-D15/M3 W4/F8 follow-ups | brief-cloudui-device.md; `r3\device-rows-final.md` |
| #158 "MC-1613 rows; mapping to be confirmed" | M1-M6 (source 585) plus D11, D12, D14 (W4 via 585), M3 spring | brief-cloudui-device.md; device-rows-final.md |

Original row text for D11-D15/M3 (quoted from `C:\Users\yor42\AppData\Local\Temp\risu-b715\b66\tickets\lanec\cloudui\r3\device-rows-final.md`, "Cloud UI r3 device rows, consolidated (main f4dfdc1dd)"):

- "D11 W4 reduced motion: Reduced motion On. At a reply with 3+ alternatives drag left and right past a third, 3 each. Expect a CSSAnimation commit-fade (~120 ms) on the new body each time; read data-commit on the body present after the step; the maintainer sees a crossfade."
- "D12 W4 low power: Low power on, Reduced motion system (OS off); same drags. Expect commit-in-back/forward, 120 ms; the maintainer sees a fade-in."
- "D13 W4 none elsewhere: under both modes, pager taps, the armed generate pull, and the first message swipe. Taps and generate: no commit animation (OQ1). First message: commit-fade or commit-in-* on its own body."
- "D14 F8 low-power spring: Low power on; a short drag released under a third (no commit, no generate). Expect one transform transition, 120 ms, ease-spring."
- "D15 (optional diagnostic, pre-fix 998e00e5a build): Reduced motion On; swipe the first message's alternatives. A commit-fade runs there (no remount)."
- "M3 spring (lane A 2026-11-12): set the OS animation keys, RESTART the app, then check the spring with reduced motion on. The first run was inconclusive because matchMedia(reduce) read false without a restart."

Common fixture/settings for A-group (from r3 brief, `r3\brief-r3-finger.md` R0): Note 9 phone 2; synthetic profile "S" with character C724-TTS (chat "Chat 1", a reply with pager 3/3, newest reply 4/5; imported from `dirtyrc-S.bin`, `p2r-s-profile.bin` left in phone Download per MC-1622, off-repo, never list Download); mock model `Agents/Tools/device/mock-openai.mjs` on 6370 reversed through the guard (reroll creates alternatives; `--delay-ms` holds a reply); Wi-Fi off. Settings: Settings > Accessibility "New chat screen (preview)" ON (`localStorage risuChatShell.enabled` '1'; the new chat shell is the only place the rows exist). Repo-available alternative fixture: `Agents/Tools/save-gen/make-chat-scene-fixture.mjs` (5 characters, 30/300/600-message chats, stored alternatives through `chat.alt` at line ~150, `--messages-n10k`).

### A1. #185 Chat sheet drag-down close (S1-S6)

Tracker text (issue #349 body line 12): "Chat sheet drag-down close: the owed phone checks (MC-1613 rows D11-D15, M3; row mapping to be confirmed). (source #185, CHORE-726)"

Original rows (quoted, `brief-cloudui-device.md` table "Rows", source 726; same text in `Agents/Lanes/cloud-ui-2026-11-12/CHORE-726.md` "Device checks for lane B", lines 60-67, which is in the repo):
- S1: "Open the + menu, the action sheet and This chat. Drag the handle down slowly: the sheet follows the finger 1:1 and the scrim fades. Release below a third: it springs back. Release past a third, or flick: it slides off and closes, and focus returns to the opener"
- S2: "Normal motion: on release there is no flash or jump back (the entry animation must not replay). Repeat right after opening"
- S3: "Scrolled This chat or Toggles: the title bar stays visible and tappable at the top; scroll back up to drag the handle"
- S4: "Reduced motion on: the finger still drives, and the settle is a short move of about 120 ms. Low power: the settle takes at most 120 ms"
- S5: "Long-press a message to open the action sheet, then lift: the sheet stays open. A later tap on the scrim closes it"
- S6: "TalkBack: the handle is not announced, and Back closes the sheet"

Results on record (off-repo, `...\cloudui\device\`):
- S1-S5 first NOT RUN (guard had no swipe, `result-cloudui.md`). Guard r11 added `swipe`/`hold` (MC-1539). Part S: S1 slow PASS, flick FAIL (`result-cloudui-g-pS.md`); S2 PASS, S3 PASS, S4 PASS, S5 PARTIAL (lift PASS, scrim-tap UNOBSERVED; `result-cloudui-g-pS2.md`, build d22990892). Flick remediation MC-1551 (windowed release velocity) and MC-1561 (window-start anchor, hold samples) still FAILED on adb flicks (`result-cloudui-fix.md`, `result-cloudui-r2.md`: 5 of 25 flicks stayed open, 3 above 0.5 px/ms). Maintainer finger run on 998e00e5a: "S1 PASS (lane A) / S5 PASS (lane A)" (`result-cloudui-finger.md` STATUS line). S6: PASS (proxy; AX-tree only, TalkBack not run, + sheet only).
- r3 brief explicitly excluded sheet rows: "The ShellSheet drag rows are out (CHORE-735)" (`r3\brief-r3-finger.md` line 8). CHORE-735 (6a8663ebe, in f832a5bf9, MC-1665) changed `finishDrag` to settle in the same frame under async; no device verdict for the sheet after it was found (Roadmap.md:415 "nothing gating left"). So S1-S4 have not been re-seen on a build that contains the CHORE-735 settle or #395 (57d93374d, sheets over the sidebar).

Fixture / settings: A0 fixture; reduced-motion and low-power set through Settings > Display (new Settings preview ON: Display page "Motion and performance", rows `display.lowPower`, `display.reducedMotion` in `src/ts/setting/displayShellSettingsData.ts:166,270`). S5 needs a message to long-press.

Steps (S1, from the original): open chat on new shell; tap + (composer plus), tap "..." message action, open This chat from header menu; each sheet shows a handle `[data-part="chat-sheet-handle"]` (not present in `wide-menu` mode, hidden for `side` at >= 900 px; ShellSheet.svelte:266-268). Drag handle down slowly then release < 30 % height; repeat > 30 %; repeat as a fast flick (> 0.5 px/ms). Expected: follow 1:1, scrim fades via `--sheet-drag`, springback or slide-off then close, focus to opener. Constants: `src/ts/chatShell/sheetDrag.ts:8-13` (close fraction 0.3, fling 0.5 px/ms, slop 4 px, velocity window 80 ms, rest lag 34 ms).

Needs finger? Touch drag, yes. Mouse is ignored (ShellSheet.svelte:119). `adb input swipe` through the guard DID engage the handle in 2026-11 (guard `swipe --duration-ms 50-5000 --dx/--dy`, README line 16; sheet rows S1-S4 ran this way), but adb flicks were intermittent (S1 flick fail). CDP `Input.dispatchTouchEvent` is the better route for the speed-sensitive flick (Agents/Tools/chatshell-cdp/lib.mjs:73 `touch()`; used on the Note 9 in Findings-2026-11-30-device-run-dq-r8.md:13). Long press for S5: CDP touch does not raise `contextmenu`; use guard `hold` (stage 438 handoff line 61).

Code paths: `src/lib/ChatShell/ShellSheet.svelte` handle 239, onHandleDown 118, finishDrag 156, settle/transform 176-186, scrim 188; pure logic `src/ts/chatShell/sheetDrag.ts` (createSheetDrag, up() 59-60); callers: PlusSheet, ActionSheet, ThisChatSheet, TogglesPanel (`src/lib/ChatShell/`); the persona drop-up is `wide-menu` (PersonaSheet.svelte:94) so it has NO handle. Tests: ShellSheet.drag tests, sheetDrag.test.ts.

Verdict: **PARTIALLY ANSWERED. RUNNABLE only as a narrow re-smoke** (S1 slow + one flick on + sheet, S2, S5 scrim-tap with CDP/guard `hold`) on a current-main build to cover CHORE-735/#395; S6 real TalkBack needs the maintainer or `Agents/Tools/tbdriver`. The tracker's "D11-D15" wording should be dropped for #185.

### A2. #186 Swipe peek, fill ring, long-press ring (W1-W6; D11-D15 W4 rows)

Tracker text: "Swipe peek / fill ring / long-press ring: the owed phone checks (same MC-1613 rows). (source #186, CHORE-727)"

Original rows (`brief-cloudui-device.md`, source 727; also CHORE-727.md lines 66-73):
- W1: "A reply with 3 alternatives: drag slowly both ways. The neighbour's two lines follow the finger at about 60 % opacity. Release past 30 %: the body slides out and the neighbour settles in one motion, with no flash. Quick pager taps during the slide do nothing extra"
- W2: "Pull past the last reply: the ring fills with the pull and keeps filling while held still, then turns accent with one haptic tick. Let go armed: the body springs back and a new reply streams from the synthetic mock"
- W3: "Long press: the ring grows under the finger from 200 ms, and the sheet opens at 500 ms"
- W4: "Reduced motion on: the peek still follows, release crossfades, and the ring fills in steps without turning. Low power: chip only, a static ring and a crossfade" (source 727 + 585)
- W5 (perf, optional): "The drag stays smooth on a long chat"
- W6: "TalkBack: the peek, meter and ring are hidden, and the "No more saved replies" / "Let go to generate a new reply" status still announces"
- plus D11-D15, M3 quoted in A0.

Results on record: `result-cloudui-finger.md` (998e00e5a): W1 PASS (incl. fling, gaps named), W2(a) PASS, (b) FAIL (rest-then-flick armed release, ruling #327), (c) PASS, haptic UNOBSERVED, W3 sheet PASS (ring start about 200 ms NOT CONFIRMED), W4 FAIL, W6 proxy PASS. Then r3 on f4dfdc1dd / 2fd6a7990 (`r3\device\result-r3.md`, verdict table): D11 PASS (9 CSSAnimation commit-fade 120 ms on `chat-message-body`, 65-120 ms after pointerup; maintainer: "crossface works, but it is not very noticeable because it appears with the sliding effect."), D12 PASS (6+6 commit-in-back/forward 120 ms; "fade in was hard to notice because of sliding effect"), D13 pager taps PASS (no animation), D13 armed pull PASS (exactly 1 request each), D13 first-message alternatives NOT RUN ("the first message has no pager in this chat"), D14 PASS with note (pointer 311 dx +96 under a third, one transform transition 120 ms ease-spring on two elements: body and peek), W2 a/b/c PASS (b: release speeds -0.926 and -1.663 px/ms above 0.5), hold fill PASS (maintainer only), haptic PASS (maintainer-reported), W3 PASS with finding (ring first frame 206-213 ms after pointerdown, sheet 530-548 ms; "ring was hard to see because it was smaller than my finger"), M3 PASS (after a real restart matchMedia(reduce) true; app Off: 260 ms spring + data-spring; Follow system: instant snap-back). D15 skipped (MC-1615). SA4/SA7 FAIL baseline = CHORE-741 (fixed in 374300067, "a reply swipe follows only the finger that started it", 2026-11-13); post-fix SA4/SA7 are CHORE-741's rows, not #186's.
- NOT RUN anywhere: W5 (perf), W6 on real TalkBack, D13 first-message-alternatives leg (needs a card whose first message has alternatives/greetings).

Fixture/settings: A0; for D11: Settings > Display > Reduced motion "On"; D12: "Low-power mode" on and Reduced motion "Follow system" with OS animation keys null (read via the guard `settings get`, set only through `settings put global animator_duration_scale` etc. if the run's permission allows); D13 first-message leg: a character with more than one greeting.

Steps (D11/D12): pager 3/3 reply; drag the body left past a third (>= 30 % of stage width), release; read `data-commit` on the new `[data-part="chat-message-body"]`, `document.getAnimations()` name/duration/easing; repeat 3 left and 3 right. Expect commit-fade (rm) or commit-in-back/forward (low power) of 120 ms; no CSSTransition on pager taps; armed pull (past last reply, hold until armed, lift without moving) -> exactly 1 mock request.

Needs finger? Touch drag with controlled speed: real finger was used 2026-11-13 (maintainer). Agents can now use CDP touch (pointerType touch); `adb input swipe` does NOT work for message gestures (pointerType ''). Release speed matters (SWIPE_FLING_PX_MS 0.5, window 80 ms, rest lag 34 ms: `src/ts/chatShell/swipeGesture.ts:5-9`); CDP touch lets the script set exact timestamps. Haptic and "felt" ring size remain maintainer-only. Real finger needed for: haptic, ring-vs-finger size, W5 feel.

Code paths: `src/lib/ChatShell/ShellMessage.svelte`: `SWIPE_START_PARTS` 32, pointer handlers 560-616, `chat-message-stage` 880, `chat-swipe-peek` 882, `chat-swipe-meter` 911, `@keyframes commit-fade` 963 and `lp-fill` 992; `src/ts/chatShell/swipeGesture.ts` (createSwipeGesture 30, meterFill 201, peekNeighbour 208, peekText 220); `AlternativesRow.svelte` (pager `chat-message-alts` line 60, end control 69); neighbour text for the first message from `ShellMessageList.svelte`. Features still exist in the described form (all identifiers found). Changed since 2026-11-13 and relevant: CHORE-741 pointerId filter (374300067), #883 "a long press on message prose opens the message sheet" (804636098, 2026-11-28; W3 ring now also starts on prose), #861 code block long-press (fa044dfdb), CHORE-818 reduce card effects (82bf9dc7c).

Verdict: **ANSWERED (PASS) for D11-D14, M3, W1-W4; STALE as an owed row.** Residual RUNNABLE: W5 perf, D13 first-message leg, D15 only if the maintainer revisits MC-1615 (pre-fix build 998e00e5a comparison, not meaningful now). If the tracker row is kept, re-run on current main only as a regression smoke (D11, D12, D14: three drags each, CDP touch). Maintainer remark on r3: commit fade is hard to see because of the slide (finding 3; CHORE-736 commit highlight).

### A3. #158 Low power and reduced motion per-device settings (M1-M6)

Tracker text: "Low power and reduced motion per-device settings: the owed phone checks (MC-1613 rows; mapping to be confirmed). (source #158, CHORE-585)"

Original rows (`brief-cloudui-device.md`, source 585; same intent in `CHORE-585.md` "Device checks for lane B", repo lines 70-76):
- M1: "Display page: switch low power on, then off. Set reduced motion to On, Off and Follow system. After each change, the chat shell, a sheet, Studio and (on restart) the boot screen follow at once. Both choices survive an app restart"
- M2: "The two settings are device-local. Export a .bin backup from the app and record that it contains neither `risuChatShell.lowPower` nor `risuChatShell.reducedMotion`. Read only the key names, never values or other settings. If a backup export cannot be inspected safely, record NOT RUN"
- M3: "OS "remove animations" ON with the app's reduced motion set to Off: the swipe spring, the sheet slide and the header slide run. With the app set to Follow system: they stop"
- M4: "The animation-speed row dims with the right reason in each combination (low power, system, reduced setting), and the slider still moves"
- M5: "TalkBack: the low-power switch announces its label; the reduced-motion group announces its legend, each option and the description"
- M6 (perf, optional): "Low power on, on a long synthetic chat: no regression in scroll or streaming (qualitative, with frame notes if measured)"

Results on record: M1 PASS (proxy: root marks and Nexus tokens, survive force-stop; boot screen and Studio visuals not observed), M2 NOT RUN ("Android export is a system save dialog; no exact-name helper route"), M3 PARTIAL then PASS (r3 R13, swipe spring after restart; sheet slide measured 200 ms Off vs 120 ms fade Follow system; header slide not observed), M4 PASS (8 combinations), M5 PASS proxy only (AX tree: checkbox "Low-power mode", group "Reduce motion" with description, 3 radios; TalkBack not run), M6 NOT RUN. Plus D12 PASS, D14 PASS (A2). All in `result-cloudui.md`, `result-cloudui-pM.md`, `result-r3.md`.

Truly owed: **M2, M5 (real TalkBack), M6**, header-slide leg of M3, boot-screen visual of M1.

Judgement against current source:
- Feature exists: `src/ts/chatShell/motionPrefs.svelte.ts:27-29` keys `risuChatShell.lowPower`, `.reducedMotion`, `.reduceCardEffects` (the third added by CHORE-818 S3); rows `LowPowerRow`/`ReducedMotionRow` in `src/lib/SettingsShell/display/` mounted by `DisplayShellPage.svelte:16,19`, row ids `display.lowPower`, `display.reduceCardEffects`, `display.reducedMotion` (`DEVICE_MOTION_ROW_IDS`, displayShellSettingsData.ts:166). Mount cap: `src/ts/chatShell/mountWindow.ts:4-5` MOUNT_CAP 100, LOW_POWER_MOUNT_CAP 60.
- **M2 premise changed.** `src/ts/drive/rtb/sideStoreConfig.ts:57` now lists `risuChatShell.reducedMotion` (not lowPower) in `UI_PREFS_KEYS` of the `.rtb` `side.ui-prefs` store. CHORE-585's claim "absent from a .bin backup" was about `.bin`. The `.bin` is the Risu save format and localStorage keys are not in it; I did not trace the `.bin` writer to confirm (UNCERTAIN, observation needed: export a `.bin` and list key names only). M2 should now also say that an `.rtb` export carries reducedMotion by design. The Android save picker can now be driven: guard `pick --id android:id/button1` (README line 9, CHORE-227 D1 save rows), so "no exact-name helper route" is no longer a blocker (check README before use).

Steps: M2: Settings > (backup export) .bin, save to a scratch name via the picker, pull file, scan for key names (do not read values); M5: TalkBack on Display page; M6: low power on, long synthetic chat (make-chat-scene-fixture 600-message chat), scroll plus a mock stream, frame notes via CDP sampler.

Needs finger? M2 no (guard pick + pull). M5 yes (TalkBack speech; `Agents/Tools/tbdriver` exists, MC-memory "Device tests: TalkBack via tbdriver"). M6 scroll via adb swipe works (native scroll, not message gesture).

Verdict: **PARTIALLY ANSWERED. RUNNABLE: M2 (re-scope to .bin vs .rtb), M6. M5 maintainer/tbdriver.** M1, M3, M4, D11, D12, D14 STALE (done).

## Group B: persona tab (#187) and Settings focus (#208)

### B1. #187 Persona tab with drop-up: DV1a to DV6 (no DV7)

Tracker text: "Persona tab with drop-up: DV1a to DV6 (no TalkBack DV7, MC-1577). (source #187, CHORE-732)"

Original rows. r1 text (`...\lanec\c732-composer\plan.md` lines 135-141), amended by plan-delta (`plan-delta.md` lines 108-125; MC-1577 "DV1 to DV6 on phone 2, no DV7"; MC-1574 puts the tab above the extras strip and translate box):
- DV1a "layout, extras empty: as r1 DV1": "open chat 1. PASS when the tab "as <name> ^" sits top-left above the composer body, the row shows + | message box | Send with the box spanning from + to Send, and Post File, "Enter key ..." and "On this device" are on the bottom row."
- DV1b "layout with extras (MC-1574)": "Turn on auto-suggestions and the auto-translate input in Settings. Do not type in the translate box. Attach one image from the synthetic gallery. PASS when the tab sits at the composer's top edge, above the attachment and suggestion strip and above the translate box, joined to the composer body, with nothing of the transcript under the tab's strip."
- DV2 select: "tap the tab. PASS when the drop-up opens directly above the tab (bottom edge within 8 px of the tab's top edge by CDP rect read), lists the default entry, Ann, Bea and the long name, and ends with "Persona settings". Tap Bea. PASS when the menu closes, the tab reads "as Bea", chat 2's tab still shows its own persona, and chat 1 still shows Bea when you go back."
- DV3 keyboard (OPQ-1 A, OPQ-3 A, K1): "Tap the message box. PASS when the tab stays visible above the composer while the keyboard is up. Tap the tab. PASS when, after the keyboard closes, the drop-up's bottom edge is within 8 px of the tab's top edge (CDP rect read) and fully on screen. Choose Bea. PASS when focus is on the tab and the keyboard stays closed."
- DV4 settings: "open the drop-up and tap "Persona settings". PASS when Settings opens on the Personas page and system Back returns to the chat with the composer intact."
- DV5 Back: "open the drop-up, press system Back. PASS when only the drop-up closes and the chat stays."
- DV6 long name (OPQ-4 A): "select the 60-character persona. PASS when the tab truncates with an ellipsis at no more than about 70 % of the composer width, there is no horizontal scroll, and the drop-up item shows the whole name wrapped over lines."
- DG1 (optional PC diagnostic, not an MC-1577 row): narrow window, open drop-up, change window height; drop-up stays on the tab.

Results on record (phone 2, main 2fd6a7990, 2026-11-13, `...\c732-composer\device\result-dv.md`, `maintainer-answers.md`, `verify-dv.md`; MC-1667, MC-1669, Maintainer-Context.md:28193-28199): DV1a PASS (tab rect l8 t617.8 w163 h44, first child of `chat-composer`, row children plus/input/send); DV1b PASS (MC-1669 route, lane B, preview flag restored OFF); DV2 PASS (maintainer, "All four as expected"); DV4 PASS with note (two Backs: Persona page -> Settings list -> chat; maintainer accepted, MC-1667); DV5 PASS (focus returns to tab); DV6 PASS (agent half + maintainer "Both look right"). **DV3: not recorded anywhere.** result-dv.md line 41: "DV3: waits (keyboard, maintainer)"; maintainer-answers.md has only DV2 and DV6 answers; the later MC entries list DV1a, DV1b, DV2, DV4, DV5, DV6 only. UNCERTAIN whether DV3 ran unrecorded; treat as owed.

Fixture/settings: synthetic profile with personas "Synthetic User", "Persona 1".."4", one renamed to a 60-char name (`longname.txt`), character C724-TTS with 2 chats ("Chat 1", "New Chat 2"); New chat screen (preview) ON; DV1b needs legacy-chat-menu toggles (auto suggestions, auto-translate input; they exist only in the legacy chat menu, records note in verify-dv.md) plus a translator choice and a gallery image through the guard `file-chooser` verb.

Steps for the still-owed DV3: open chat on new shell (phone, width < 900 so `variant="dropup"`); tap the message box (soft keyboard opens; `innerHeight` 773 -> 445 with `visualViewport.height` 444.95 was observed on the Persona settings page, so the layout viewport resizes); read the tab rect while the keyboard is up (`[data-part="chat-composer-persona"]`, must be on screen and above the composer); tap the tab, dismiss the keyboard (`KEYCODE_BACK` through guard or the drop-up opens after the box blurs), read the menu rect `[role=menu][aria-label="Choose persona"]` bottom within 8 px of the tab top and fully inside the viewport; choose a persona; read `document.activeElement.dataset.part === 'chat-composer-persona'` and that the keyboard stays closed (`visualViewport.height` equals layout height).

Needs finger? DV3 no real finger needed: CDP touch or guard `tap` after a fresh `locate-css`; the IME opens for a real focus on the textarea. Samsung keyboard behaviour (Cheonjiin) is the only OS-level variable.

Code paths: `src/lib/ChatShell/ShellComposer.svelte` (tab button line 225, hint 226, CSS 285-295, `onpersona` prop 30), `src/lib/ChatShell/PersonaSheet.svelte` (dropup branch 94-105: `ShellSheet kind="menu" mode="wide-menu" placement="above"`, `openSettings` 50 closes first then `openPersonaSettings`; menuitem `chat-persona-settings` 101; sheet branch 107). Source has changed since 2026-11-13 (tab restyled in UI-S7: f651bc274 "persona tab, action sheet order" 2026-11-20; f5f12231f 2026-11-26 "persona tab clearance"), the tab now has a clip-path notch drawn with `::before/::after`. The DV1a numbers (h44, joined to composer border 0.77 px) were measured on the pre-UI-S7 shape; the structural PASS conditions (first child of composer, above extras, 70 % max, drop-up attached) still describe the code.

Verdict: **DV3 RUNNABLE (owed). DV1a, DV1b, DV2, DV4, DV5, DV6: STALE as owed rows (PASS 2026-11-13)**; an optional one-pass regression look on current main is justified only because UI-S7 restyled the tab after the PASS. No TalkBack DV7 (MC-1577).

### B2. #208 Closing Settings opened from the persona tab returns focus to the tab (DV4 recheck)

Tracker text: "Closing Settings opened from the persona tab returns focus to the tab (DV4 recheck). (source #208, CHORE-742)"

Original rows (`...\lanec\c742\plan.md` lines 87-95, "Device recheck (lane B, phone 2 ...)"):
- DV-R0 read: `JSON.stringify({ s: localStorage.getItem('risuSettings.enabled'), c: localStorage.getItem('risuChatShell.enabled') })`; preview must be on, turn on through Settings > Accessibility if off.
- DV-R1 (switch off; the failing case): "tab -> Persona settings. While Settings is open, read `!!document.querySelector('[data-part="settings-shell"]')` (expect false) and `!!document.querySelector('.setting-bg')` (expect true). Back, Back, then read `document.activeElement?.getAttribute('data-part')`: expect `chat-composer-persona` (pre-fix build: BODY, m-dv4-back2.json)."
- DV-R2 (switch on via Settings > Display, checkbox `data-setting="settings-shell-preview"`, read back '1'): same route; `settings-shell` present; expect the tab; turn off again and read back '0'.
- DV-R3: "DV5 repeat (drop-up Back): expect the tab."
- "Restore the chat-shell preview to its recorded state at the end."

Result on record: `...\c742\device\result-c742.md` (2026-11-13 22:53): "PASS (Part 0 RESTORED, Part 1 installed, Part 2 DV-R1 and DV-R2 and DV-R3 all PASS, 4 + 3 + 3 repeats)", build e9ffc7972 (installed base.apk sha 489ab39d..., phone 2, guard r12). The row is therefore already answered; the tracker was not updated. Side effect recorded there: stepping the pager restored tail rows hidden by an earlier swipe (not a loss).

Current source: `src/lib/Setting/Settings.svelte:29-40` (legacy Settings `onDestroy` -> `afterFlush` -> `restoreOpenerFocus()`) and `src/ts/settingsShell/settingsOrigin.ts:80-94` (`restoreOpenerFocus`: refocuses recorded opener, else first `[data-part]` equal to the recorded part); unit test `Settings.focus.svelte.test.ts`. PersonaSheet.svelte:50-53 closes the drop-up first so focus is on the tab before Settings records its origin. Feature present in the described form.

Verdict: **STALE (answered PASS 2026-11-13).** If the maintainer wants a repeat, it is cheap and RUNNABLE agent-side: CDP touch tap on the tab, tap "Persona settings", KEYCODE_BACK x2 via guard, read `document.activeElement` (both legacy and new Settings screens, two switch states).

## Group C: loading older messages (#205), long chats (#210)

### C1. #205 Loading older messages during a fast scroll: Note 9 rows D1-D7

Tracker text: "Loading older messages during a fast scroll: Note 9 rows D1 to D7. (source #205, CHORE-637)"

Original rows (PR #135 body "Limits / owed", quoted): "Owed Note 9 device rows (lane A): D1 momentum continues past the old top; D2 no pull-back; D3 the stall happens while the compositor offset is above 0; D4 a slow reader loads about one screen early; D5 a long fling across several loads; D6 records the accepted limitation; D7 a jump near the window top keeps its 1 s hold." Mechanism (same PR): trigger is `max(100 px, one screen) + upward speed x last measured load time`; "Accepted: a very fast fling that starts near the top of a short window may still hit the top." No finer row text exists (Roadmap.md:324 says only "Owed Note 9 rows D1 to D7"; Handoff-2026-11-06-laneA.md:53 has "mapping of lane B's D1-D7 claims to the device runs: TODO(evidence)" for the pre-fix trace).

Results on record: none for the fix. Only the pre-fix investigation trace (`b61\stalled\q2144\c637\result.md`, MC-2143: fling ended +700..+733 px off on PC; Note 9 stall 380-700 ms while a fling reaches the top in 1-3 frames). Findings-2026-12-04-phone-batch-b.md:89 confirms not run. #349 line 35 also wants the warmth re-test "after #205's D1-D7".

Fixture/settings: a long synthetic chat on the Note 9 (> 2 windows; mount cap 100/60 low power, `mountWindow.ts:4-5`): `Agents/Tools/save-gen/make-chat-scene-fixture.mjs` (600-message chat; `--messages-n10k` for 10,000) imported via the app's load-backup UI (`Agents/Tools/device/import-bin.ps1`, `fixture-push.ps1`); new chat shell ON; low power OFF (and a second pass ON). Build must be main >= merge b725946a9 (all current main).

Steps (inference from the row texts, not from a recorded script): open the chat at the newest message; scroll to near the top; (D1) a hard upward fling that reaches the load trigger: record that momentum continues past the old top (scrollTop keeps decreasing after the load) and (D2) there is no pull-back (no scrollTop jump toward newer after the restore); (D3) sample scrollTop and compositor offset around the 380-700 ms stall: the stall must begin while offset > 0 (trigger early); (D4) a slow reader scrolling up loads about one screen before the top (`olderPrefetchDistance`: max(100 px, clientHeight) + speed x loadMs); (D5) one long fling across several loads (no jumping); (D6) record the accepted limitation (very fast fling from near the top of a short window may still hit the top; note only); (D7) a jump (scrubber/jump sheet/search result) landing near the window top keeps its 1 s hold (`JUMP_HOLD_MS`, `realign.start` ShellMessageList.svelte:395/765).

Needs finger? Flings: `adb input swipe` through the guard drives native scrolling and has been the fling source (`Agents/Tools/chatshell-cdp/device/README.md` lines 43-53: `obsfree.mjs fling <startScrollTop> <y0> <y1> <durMs>`, swipe x 540 y 600 -> 1500; also guard `swipe --duration-ms`, README line 16). CDP touch drag-release also yields velocity (chatshell-cdp/harness.mjs fling, README line 138). No real finger needed for D1, D2, D4, D5, D7; a human is useful only to judge "feel". D3 needs a read-only CDP sampler of scrollTop/rects (`Agents/Tools/chatshell-cdp/device/obsfree.mjs`, `analyze.mjs`).

Code paths: `src/ts/chatShell/olderPrefetch.ts` (olderPrefetchDistance, nextLoadEstimate, createUpwardSpeed; speed cap 25 px/ms, load cap 1500 ms, first load assumes 600 ms); `src/lib/ChatShell/ShellMessageList.svelte`: `olderSpeed = createUpwardSpeed()` 822, `loadOlder()` 839-875 (measures load, `realign.start()`), trigger at 922-923 (`host.scrollTop < olderPrefetchDistance({...held: realign.isActive()})`), `createLoadRealign` 183, `win = shellWindow(...)` 123, `STEP_HOLD_MOUNT_CAP` 50. Mount window cap code `src/ts/chatShell/mountWindow.ts`. Tests: ShellMessageList component tests C1-C4 per PR.

Verdict: **RUNNABLE** (feature present unchanged since the PR, the file and functions the PR names exist; ShellMessageList changed only for #514/#438/UI-S7 layout since). Medium-length row (about 1-2 h with sampler). Note: row D6 is an observation, not pass/fail.

### C2. #210 Long chats: scrubber, jump sheet, in-chat search

Tracker text: "Long chats: the owed phone checks for scrubber, jump sheet and in-chat search. (source #210, CHORE-744; the scrubber translation check goes to #162, not here)"

**Original row list: NOT FOUND as one enumerated list.** The issue says only "finish the owed phone checks". Row ids come from lane B's CHORE-744 runs (off-repo `...\laneb\build-63d5\rows\`, `...\laneb\rows-7583\`, summary files) and the repo spec `docs/design/chat/SLICE4_SPEC.md` (§11 floor-device targets; "known gap" lines). What the records say is still owed (quoted from `build-63d5\rows\summary.md`, `phone2\result.md` lines 78-81, `rows-7583\summary-744b.md`, MC-1940/MC-1941):
- Maintainer-only: "DV-B3-7 TalkBack continuous reading across a highlight"; "DV-C5 (TalkBack)"; "C1 NOT COVERED (OS edge gesture)"; "C4 felt haptics" (the app's vibrate calls were measured via CDP: 9 calls for 0.02->0.98, 4 back, 0 off); A3 visual rows: "The message lands in the upper third" (number, date, search jumps) and "Jump to latest shows a short glide"; DV4 (744b) TalkBack.
- Agent-runnable leftovers: "DV-B3-3 PARTIAL: open and close-above pass. 'A step closes it' is not covered, because a far step unmounts the row; no near step with a details block was tried"; "DV-C6 streaming leg and the soft keyboard" (MC-1940: "Owed rows: DV-C6 streaming leg and the soft keyboard on the phone or a mock run"); "C10 NOT RUN: the switch did not fit the 1.5 s window"; "C9 INCONCLUSIVE" (long tasks 66 and 202 ms, no CPU profile); "C8 PARTIAL: only the CSS class path"; "DV13 (hold Enter) NOT COVERED for true key repeat"; "DV10 swipe step hold NOT COVERED"; "DV12 FAIL on 'position kept'" (the Settings round-trip drift; that became CHORE-783, now its own ticket); "DV-B3-5 translate not run".
- Passed (so not owed): A3 D4r-1..5, D1r-1..4 (phone 2); 744b DV1, DV2, DV2b, DV9, DV9b, DV3 (Hangul), DV5, DV11 closed states; B3 DV-B3-1, 2, 4, 6, 8, 10, 11, 12; C3 hold/drag, C4 valid via CDP touch.
- CHORE-798 follow-ups (MC-1940) have merged: Scrubber ResizeObserver `Scrubber.svelte:240-241`, forced-colors `color: CanvasText` `ChatShell.svelte:1203`. Later scrubber work: #1227/#1250/#1281 (scrubber moved below the floating column; More actions vs thumb overlap; owed rows N1-N5 in `Agents/stages/1281/STAGE_HANDOFF.md:5`; observed overlap in `Findings-2026-12-04-phone-11.md:57`), a different ticket.

Fixture/settings: long synthetic chats: 20,000-message chat used for C3 (`c744b-rows.bin`, generator `genb3.mjs`, off-repo); repo equivalent `Agents/Tools/save-gen/make-chat-scene-fixture.mjs --messages-n10k`; mock `mock-openai.mjs` for the streaming leg; Settings: new chat screen ON, haptics key `risuChatShell.haptics`.

Steps: not recorded as a script beyond the rows above; each leftover is a single scenario. Example DV-C6: open a long chat, start a mock stream, confirm the scrubber/jump chip behave while streaming and with the soft keyboard up (tap composer), read `[data-part="chat-scrubber"]` rect/opacity, `visualViewport`.

Needs finger? TalkBack, felt haptics, OS edge gesture: yes (maintainer). Others: CDP touch/adb swipe suffice (scrubber thumb drag uses pointer events: `Scrubber.svelte:259` `onThumbDown`; adb swipe pointerType '' failed for haptics, so use CDP touch).

Code paths: `src/lib/ChatShell/Scrubber.svelte` (root 255, thumb 259, bubble 262, hidden opacity 271), `JumpSheet.svelte` (`chat-jump-number` 84, `chat-jump-date` 94, `chat-jump-bookmarks` 105), `FindBar.svelte` (111-116), `FindFiltersSheet.svelte`, `FindResultsSheet.svelte`, wiring in `ChatShell.svelte:300-304,1161` and `ThisChatSheet` entries; search marks `mark.search-mark` (ChatShell.svelte ~1203). Spec: `docs/design/chat/SLICE4_SPEC.md` §11.

Verdict: **PARTIALLY ANSWERED; the tracker row is under-specified. RUNNABLE for the agent-side leftovers (DV-B3-3 near step, DV-C6 streaming/keyboard, C10, DV10, C9 with a CPU profile); maintainer-only for TalkBack/haptic feel/edge gesture/visual rows.** Recommend the runner be told to list its own row set from the leftovers above rather than trust "the owed phone checks".

## Group D: alternate replies (#176) and the #1466/#1484 row

### D1. #176 Alternate replies: three tracker rows

Tracker text: "Alternate replies: per-send cost. (source #176, NEW-478-device)", "Alternate replies: the click race (stale-row race, 7f). (source #176)", "Alternate replies: restart or upgrade with alternates present (D-B1). (source #176)". Issue #176 text: "phone checks from CHORE-478: per-send cost, a click race, and a restart or upgrade with alternates present."

Original rows (off-repo `devbatch31\checklist.md` "Case 7. CHORE-478 Batch B items the smoke did not cover (D-B1 is TIMING)", lines 162-175; plan v5b `R\plans\chore478\v5b\result.md` named there is not in the folders I read):
- "7f stale-click guard (TB21, `expectedId`): needs a click on a row whose message changed between render and click; by taps this is a race. Attempt: with a delayed reply pending, tap an arrow, then tap the same arrow immediately again; record. UNCERTAIN whether it can be provoked on a device; if not provoked, mark NOT REACHED (unit-test-only), do not claim PASS."
- "7h D-B1 (TIMING, optional and only on the maintainer's/lane A's word ...): per-send encode cost with about 4000 sibling records and their parked `mem` (F14 ship condition) on a synthetic profile; needs the savepass meter (KEY switches) and a profile of about 4000 records that has no generator yet (TODO(evidence)). Mark it as "needs a PC-side profile builder; perf-analyzer"."
- "7e persistence across restart (B1/B8): after rerolls and one Branch, `am force-stop`, relaunch (wait 60 s idle before the stop so the save loop commits), reopen the chat: siblings, counters and the parked-tail control are intact. PASS = same state; FAIL = any sibling lost (a data-loss lead: stop, keep the phone state, MC-350)."
- devbatch32 V6 text (`devbatch32\checklist.md` 138-143): "UI-made character, mock at `--delay-ms 8000` ..., reroll once so a sibling pair exists; send, and while the reply is pending tap an arrow and immediately re-tap it (adb `input tap` x2, 50 ms apart); also tap the arrow once the reply lands (a row whose message changed between render and click). Record mock request count and the message list. Pass: no extra generation request beyond one per intended press (mock log count), the counter is consistent, no wrong sibling selected. Fail: a request for a changed row or a wrong selection. If the race cannot be provoked in 5 attempts: NOT REACHED (unit-test-only), not PASS."
- **"restart or upgrade with alternates present (D-B1)": the exact wording and an "upgrade" leg were NOT FOUND.** Closest records: 7e (restart) and D-B1 (per-send cost). The "upgrade" half (an installed build older than the alternates feature, upgraded in place with alternates already stored) has no source row; MC-350 (saved data read in place across builds) is the governing rule if it is meant.

Results on record: 7a, 7b, 7d, 7e, 7g PASS by report 2026-11-01 (Roadmap.md:219, `devbatch31`, Note 9 phone 1, synthetic); 7c matches plan TB13 (checklist expectation wrong). 7f: `devbatch32\p1c\result.md` (2026-11-01): "V6 PASS (n=1 provocation set, race on changed row not provoked)": 1 reply then 4 intended generations = 4 mock POSTs (a double tap 50 ms apart gave exactly one request; two taps 1 s apart while pending gave one; counters 3/3, 4/4, back/forward 3/4, 2/4, 1/4, 2/4 with no extra request, no wrong sibling). The stale-row sub-step is "NOT REACHED (unit-test-only)". 7h D-B1 an accepted gap (lane A decision 4). Roadmap.md:219 final line "owed to devbatch33: the 7f stale-row race and D-B1". No later run found.

Fixture/settings: legacy chat screen is what 7f exercised (`Chat.svelte` `button-icon-reroll` 916/927, `button-icon-unreroll` 910/922, `expectedId` prop 101-142); the new shell uses `AlternativesRow.svelte`. UI-made character, mock-openai `--port 6271 --delay-ms 8000` (`Agents/Tools/device/mock-openai.mjs`), `adb reverse` for that port only, Wi-Fi off. For D-B1: a profile with about 4000 sibling records and parked memory: no generator found; `make-chat-scene-fixture.mjs` can write stored alternatives (`chat.alt` via `storedAlternatives`, line ~150) so a builder is now plausible; the measure uses `src/ts/storage/store2/savePassMeter.ts` (switch `risu-measure-savepass` = `on`; set, wait 12 s, cold start, read back, per devbatch32 V7 notes).

Judgement vs current source: reroll/alternates feature and `expectedId` exist (`Chat.svelte:101-142`, `AlternativesRow.svelte`, `src/ts/process/rerollHistory.ts:12` `rerollBase`, `composerActions.svelte.ts`). **D-B1 is STALE in its written form**: it measured the pre-store2 per-send "encode" of the whole save; storage was rewritten to store2 (save loop, unit writes, `saveEncoder.ts`), so the measurable quantity is now the save-pass cost of a send with large `chat.alt`; the F14 ship condition and threshold are not in a source I could open. It needs a re-scope by a designer/perf-analyzer before a runner starts it.

Needs finger? 7f race: taps; `adb input tap` x2 50 ms apart works through the guard (used 2026-11-01, `input tap` x2 in one shell call per p1c result; verify the guard's current rule on chained taps: README `tap`/`tap-home` are single-tap verbs, a two-tap-in-one-call is not an obvious guard verb now, so use CDP `Input.dispatchTouchEvent` pairs for exact 50 ms spacing). 7e: guard `am force-stop` + start. D-B1: no finger, needs fixture + meter.

Verdict: 7f stale-row race **RUNNABLE but UNLIKELY TO BE PROVOKED (accepted NOT REACHED / unit-test-only; recommend the maintainer close it as accepted)**; restart persistence (7e) **STALE (PASS 2026-11-01), re-run optional on store2 because persistence was rewritten since (that part is a different risk class: MC-350)**; per-send cost (D-B1) **STALE in form, needs re-scope**; "upgrade with alternates" **NOT FOUND**.

### D2. #1466 / #1484 mirrored preset field reasoningEffort row

Tracker text (task): the owed row of #1466/#1484. Original text (PR #1482 body "Device rows owed (not run)", quoted): "Note 9, heavy and light: (1) toggle Click Text to Edit then close, (2) toggle a display setting then close (control), (4) a mirrored preset field such as reasoningEffort then close." #1484 body: "Device rows from #1466 (Note 9 heavy and light, inert toggle then close, display toggle then close, mirrored preset field reasoningEffort then close) are still owed and not run." (Row (3) is not listed in the PR text.)

Result on record (`Agents/mc/1484.md` MC-8913, and `%TEMP%\risu-b715\1484\n9\run3\n9-result.md`, Note 9 phone 1, release-kind test-signed APK of 6f00d6a6d sha 454FC4A9...D74C34C, synthetic HEAVY1462 and LIGHT1462, 3 reps): "In 48 visits (idle, Click Text to Edit, zoom, line height) no chat row was rebuilt ... The control (Text Outlines toggle, not live) rebuilt in all 12 visits." Row 3 (reasoningEffort) "NOT RUN: no Reasoning Effort control is rendered for the active preset on the phone UI. ... It stays covered by the jsdom collector test with the real slot sync (chatSurface.visitMarks V6b) and the earlier PC row." So rows (1) and (2) are ANSWERED (PASS), the reasoningEffort row is the only owed row. "No base-APK comparison ran." The tracker should drop rows (1) and (2).

Why the control was absent (verified in source): `src/ts/setting/botSettingsParamsData.ts:275-293` renders `params.reasoningEffort` only when `ctx.modelInfo.parameters` includes `reasoning_effort`, `reasoning_effort_min_medium`, `reasoning_effort_none` or `reasoning_effort_xhigh`; the run's preset used a custom OpenAI-compatible model, which has none. Models with it: GPT-5 family parameter sets (`src/ts/model/types.ts:155-159`: GPT5Parameters, GPT5NoneParameters, GPT5XHighParameters, GPT5ProParameters).

Fixture/settings to make the row reachable (inference, not yet done on a device): in a Settings visit BEFORE the measured one (model change is a display-affecting key and would itself rebuild), set the active preset's model to a GPT-5-family model (no API key needed; nothing is sent), then restore. Heavy and light synthetic cards: generator `gen-fixture.mjs` in the #1462 run scratch (not committed; seed 1462; HEAVY1462: 80 KB card CSS, 40 triggers, 2,003-line Lua; `Agents/Findings-2026-12-07-heavy-profile.md:56-64`), imported with the CDP in-page File recipe used in that run (maintainer ruling for that run only, findings line 123).

Steps (the row): open the heavy chat (tag the visible `.chattext` rows with a marker attribute via read-only CDP evaluate `Runtime.evaluate`), open Settings > Chat Bot > Parameters, change Reasoning Effort (a segmented control: Low/Medium/High), close Settings, read whether tagged rows survived (rebuild = rows disconnected and re-added) and the close-to-quiet time (long tasks); restore the value; repeat 3 times on heavy and light. Expect no rebuild: `reasoningEffort` is in `INERT_SETTING_KEYS` (`src/lib/ChatScreens/chatRowInertKeys.ts:29`) and the slot-sync write to `botPresets` is quiet (`src/ts/storage/presetSlotSync.svelte.ts:26` maps `reasonEffort: 'reasoningEffort'`); the task says record whether rows rebuilt or not (either outcome is informative, since `botPresets` itself is not inert). Rebuild decision code: `src/lib/ChatScreens/chatSurface.svelte.ts` `onSettingsClosed` (97-124; on origin/main the visit-collector clauses are the same plus the `LIVE_DISPLAY_KEYS` list from #1484).

Needs finger? No. Taps via guard after `locate-css` (segmented control), CDP read-only for row identity. The #1466 run used guard + CDP on the Note 9 with a heavy profile (heavy chat close-to-quiet 1.7-2.2 s control).

Verdict: **RUNNABLE** only after choosing a GPT-5-family model for the preset (prerequisite, not yet attempted); otherwise STALE as a UI route (the control cannot appear for the custom model). Alternative if the maintainer does not want a model switch: the jsdom collector test V6b remains the coverage and the row is "accepted NOT RUN".

## Blast radius and load-bearing risks

- Tracker accuracy: 11 of the 14 rows in scope have a recorded answer off-repo (A1 partial, A2, A3 partial, B1 except DV3, B2, D1 partial, D2 two of three). Running them again without reading this inventory would repeat finished work; the PASS records live only in %TEMP% (`b66\tickets\...`, `devbatch3x`, `1484\n9\run3`). Consequence: copy the verdict lines into the tracker or an Agents/ record before the folders are pruned (a decision for lane A, no repository write made here).
- Mapping fix: "MC-1613 rows D11-D15, M3" for #185 and #158 is a mislabel; correct ids given in A0.
- Source drift relevant to a rerun: UI-S7 persona tab restyle (f651bc274, f5f12231f), CHORE-741 pointer filter, #883 prose long-press, #395 sheets over sidebar, CHORE-735 same-frame settle, CHORE-818 reduce card effects, mountWindow caps, #1250/#1281 scrubber layout, store2 storage rewrite (D-B1 form), `.rtb` carrying reducedMotion (A3 M2).
- Runner constraints (from the guard README and rows): adb `input swipe` is fine for sheet handles and native scroll flings but not for message gestures (pointerType ''); CDP touch for message drags; long press via guard `hold` (CDP touch raises no contextmenu); TalkBack, haptic feel, OS edge gesture are maintainer-only. Playground rules for the two spare Note 9s (serials in guard README line 22) allow agent-run rows with synthetic data; Tab S9 and Fold 7 are not in scope. I did not run anything on a device.

## UNCERTAIN / observations that would settle them

1. #187 DV3: ran unrecorded? Observation: ask lane B / search `b66\tickets\lanec\c732-composer\device\dv1b\` for a DV3 reading (not found in the files I read).
2. A3 M2: does a `.bin` export contain any `risuChatShell.*` key? Observation: export on a test profile and list key names only (guard `pick --id android:id/button1`, then pull).
3. Whether sheet drag still behaves after CHORE-735 and #395 on a device: no record; observation = S1/S2 on a current build.
4. D1 "upgrade" leg: no source; ask lane A what was meant before running.
5. #210's full owed set: reconstructed from three lane B summaries; a human (lane A) should confirm the list.

## Scratch artifacts (outside the repository)

- C:\Users\yor42\AppData\Local\Temp\risu-b715\349-phone-chatui\ : issue349.txt, comments349.txt, i<N>.json (issue bodies), pr135.json, pr1482.json, and this file. No repository file was written or modified.

## Escalation

None required. Single-source claims that matter for a decision (A0 mapping; B2 PASS; D2 NOT RUN reason) were each checked in two places (A0: device-rows-final.md plus result-r3.md plus MC-1613; B2: plan.md plus result-c742.md plus MC-1682; D2: mc/1484.md plus PR #1482 body plus botSettingsParamsData.ts:275-293).
