# Findings: #349 phone chat-UI batch (Note 9, release APK of origin/main b2a512ed8), 2026-12-07

Refs #349 and #1484. Record only: no application code changed. Lane A ticks the tracker rows.

## Run identity

- Source: origin/main `b2a512ed8482f16844ebf70a3870f69fc4935a15`, clean isolated worktree (`git status` showed only the known AndroidManifest.xml and gradlew eol churn; `git diff --ignore-cr-at-eol --stat` empty). Only the two gitignored generated Android items (the `generated` Kotlin folder and `proguard-tauri.pro`) were copied in from the main checkout, as the lane recipe allows.
- Build: `Agents/Tools/device/build-apk.ps1 -Kind release` (exit 0, `checkReleaseDist` pass), unsigned APK SHA-256 `D8E84B11...FB4B66`. Test-signed with `sign-install.ps1` (test key SHA-256 `69c387cd...29aaf` (labelled testKeySha256 in the install result)) and installed: device `base.apk` SHA-256 `f174781e8b92d835f65d1a31e03507803b75e7510cf165386c37ee0e4267618c` (read back by `adbg apk-readback`, match=yes). The android-build lease and heavy-job slot A were held for the build and released after the APK was pinned; the worktree was removed after deleting the jniLibs link.
- Device: Note 9 phone 2 (`2ac80128013f7ece`, SM-N960N, Android 10, WebView Chrome/156), granted by the pool after the #194 session released it (phone 1 was leased to #1463; lane A confirmed phone 2 for this session). Lease request `p349-n9`; census start and end identical (no helpers, nothing stranded; `workflow-device-reset.mjs end` released clean). Wi-Fi off at start and end of both runs (`wifi_enabled=off associated=no validated=no`); only own ports 6311 (mock, reverse) and 6312 (DevTools forward); both removed at the end; `reverse --list` empty at the end.
- Data: synthetic only. Fixture `c349-scene.bin` from `Agents/Tools/save-gen/make-chat-scene-fixture.mjs --messages-n10k --plain-fetch off` (six characters: N30, N300, N600, N600 Prose, R1, N10000 with 50 stored alternates on message 9998), mock `Agents/Tools/device/mock-openai.mjs` on 6311.
- Roles: one `investigator` (row inventory), two `device-tester` runs (registered `349-dev1`, `349-dev2`; the orchestrator renewed and released the lease). Raw per-run result files are copied here: `Agents/Findings-2026-12-07-phone-chatui-349-run1-raw.md`, `...-run2-raw.md`, and the inventory `...-inventory.md`. Screenshots and per-trial JSON stay in `%TEMP%\risu-b715\349-phone-chatui\run1` and `\run2` (screenshots show the phone's file picker and are not for sharing; none are committed).
- Deviations common to both runs (all recorded by the runners): the guard `swipe` and `hold` verbs failed `locate-css` (list and header edges 411.4 CSS px against `innerWidth` 411, exit 6), so flings, drags, taps and long presses used CDP (`Input.dispatchTouchEvent`, `Input.synthesizeScrollGesture`). A PASS therefore shows page pointer logic, not OS touch delivery (lane A's standing caveat, MC-1669). The app cannot read `/sdcard/Download`, so the fixture was pushed to `/sdcard/Android/data/io.github.yor42.risutanium/files` by exact name and removed afterwards.

## Row status

Status words are the ones the issue uses: done (run, with observations), NOT RUN, STALE (already answered or the row no longer exists in that form; reason given). "Answered earlier" means a record exists only under `%TEMP%\risu-b715\b66\tickets\...` and similar scratch folders (see the inventory), not in the repo.

| Tracker row | Status | Where |
|---|---|---|
| #185 chat sheet drag-down (S1 to S6; the tracker's "D11-D15, M3" is a wrong mapping, see below) | done for S1, S2, S5 on + menu and message action sheet; "This chat" sheet NOT RUN; S6 TalkBack NOT RUN | R3 |
| #186 swipe peek, fill ring, long-press ring (W1 to W6, D11 to D15, M3) | D11, D12, D14 done as a smoke; D13, D15, W1 to W3 STALE (answered earlier or skipped by MC-1615); W5, W6 NOT RUN | R4 |
| #187 persona tab with drop-up DV1a to DV6 | DV3 done; DV1a, DV1b, DV2, DV4, DV5, DV6 STALE (answered 2026-11-13 on 2fd6a7990; the persona tab was restyled afterwards in UI-S7, so this is a record, not a re-check on b2a512ed8) | R1 |
| #208 closing Settings from the persona tab returns focus (DV-R1 to DV-R3) | STALE (answered 2026-11-13 on e9ffc7972; code unchanged in form) | inventory B2 |
| #158 low power and reduced motion (M1 to M6) | M2 done (.bin key scan), M6 done (soft numbers); M1, M3, M4 STALE (answered earlier); M5 TalkBack NOT RUN | R5, R6 |
| #205 loading older messages during a fast scroll, D1 to D7 | D1, D2, D5 done; D3 NOT RUN; D4 not reached; D6 not run separately; D7 NOT RUN | R2 |
| #210 long chats: scrubber, jump sheet, in-chat search | original row list NOT FOUND; agent-side leftovers run as DV-B3-3 near step, DV-C6, search landing, jump sheet; TalkBack, haptics, edge gesture NOT RUN | R7 |
| #176 per-send cost (D-B1) | STALE in written form (measured the pre-store2 whole-save encode; needs a re-scope), NOT RUN | inventory D1 |
| #176 click race (7f) | done, stale-row race NOT REACHED in 5 attempts | R8 |
| #176 restart or upgrade with alternates present (D-B1) | restart done (7e, same state after force-stop); "upgrade" half NOT FOUND (no source row), NOT RUN | R8 |
| #1466/#1484 mirrored preset field `reasoningEffort` then close Settings | done (control rendered with a GPT-5-family model) | R9 |
| #1466/#1484 inert toggle and display toggle rows | STALE (ran 2026-12-07 on phone 1, MC-8913) | `Agents/mc/1484.md` |

Mapping correction for #185 and #158 (from the inventory, verified against `Agents/Lanes/cloud-ui-2026-11-12/CHORE-726.md` and the r3 rows file): MC-1613 "D11-D15, M3" are W4 reduced-motion and low-power rows (D11, D12, D14 commit-fade, commit-in and spring; D13 pager taps and armed pull; D15 optional pre-fix comparison; M3 OS animation keys with restart), which belong to #186 and #158. The #185 sheet rows are S1 to S6 in CHORE-726. Source of the earlier answers: `%TEMP%\risu-b715\b66\tickets\lanec\cloudui\...`, `...\c732-composer\device\`, `...\c742\device\`, `devbatch31`/`devbatch32`, `1484\n9\run3`; their verdict lines are summarised in the inventory file and are not in the repo elsewhere.

## Observations per row

### R1 #187 DV3 (persona tab with the soft keyboard up), chat C664 N30, new chat screen, innerWidth 411

Row text (inventory B1): tap the message box, the tab stays visible above the composer while the keyboard is up; tap the tab, after the keyboard closes the drop-up bottom edge within 8 px of the tab top and fully on screen; choose a persona, focus on the tab and the keyboard stays closed.

- Personas created through Settings > Persona (Ann renamed from "Synthetic User", Bea created); the composer menu then listed Ann (Default persona), Synthetic User, Bea.
- Keyboard up (guard `locate-css` on `textarea` then `tap`): `visualViewport.height` 445 = `innerHeight` 445; tab `[data-part="chat-composer-persona"]` rect t 315 b 359, composer rect t 358.2; tab on screen above the composer body: criterion met.
- Tap on the tab: keyboard closed (viewport 773.7); menu `[role=menu][aria-label="Choose persona"]` rect t 423.9 b 644.4 l 0 r 340, tab top 643.7, so menu bottom minus tab top = +0.7 px (within 8 px: met), fully inside the viewport: met.
- Choose Bea: `document.activeElement.dataset.part` = `chat-composer-persona` (met), keyboard stayed closed (met).
- Side observation, not a criterion: the tab read "as Bea" before the menu opened and "as Synthetic User" after choosing Bea; `aria-checked` stayed on "Ann / Default persona" before and after. Cause not examined; reported as seen (lane A to decide whether it needs a ticket). It touches DV2 ("the tab reads as Bea"), which the Row status table marks STALE; it was not run as DV2 and this single observation is not a verdict on it.
- Screenshots (run1): `r1-04-kbd.png`, `r1-05-menu.png`, `r1-06-after.png`.

### R2 #205 D1 to D7 (older messages during a fast scroll)

Row text (PR #135, inventory C1): D1 momentum continues past the old top; D2 no pull-back; D3 stall happens while the compositor offset is above 0; D4 slow reader loads about one screen early; D5 long fling across several loads; D6 records the accepted limitation; D7 a jump near the window top keeps its 1 s hold.

Method and its limits: a read-only `Runtime.evaluate` sampler (scrollTop, scrollHeight, oldest mounted index) every 3 to 50 ms (CDP round trip, not every frame); flings by CDP `Input.synthesizeScrollGesture` (touch source), not an OS fling; setting `scrollTop` on a freshly opened chat was not held (rows realise heights after scrolling), so trials start wherever the previous one ended.

- D1 (3 reps on N600): rep 1 no older load; rep 2 one load at scrollTop 1274 -> 4919, then scrollTop never changed again (momentum stopped at the load); rep 3 no load. An earlier trial (900 px at 6000 px/s) loaded at scrollTop 1618 -> 4990 and kept moving to 6380. Criterion "momentum continues past the old top": met in one trial, not met in one, not reached in two.
- D2: no move toward newer rows after any load that added rows. Separate event seen in every trial: `scrollHeight` +1440 to +1460 and `scrollTop` +1000 to +1450 within one sampler gap with no change in mounted rows; on a freshly opened chat three such events moved the anchor row by about -770 to -1050 px (raw files `r2-d1-r1.json`, `r2-d1-s3.json`). Criterion no pull-back: met for load events, not met for those three height events (cause not examined).
- D3: NOT RUN (the sampler cannot read the compositor offset). Main-thread sampler gaps at loads were 49 to 370 ms, with scrollTop 1274 to 5067 at the start of a stalled gap.
- D4: not reached. Two slow scrolls (400 and 300 px/s over 12 to 14 s) never triggered a load; scrollTop minimum 2405 and 1444, then a +1455 height jump before the top.
- D5 (3 reps, 12000 px at 9000 px/s): 1, 2 and 1 loads (mounted rows 31 -> 46, 46 -> 76, 76 -> 91); scrollTop kept changing for about 4 s after each load; no case of motion stopping at a load.
- D6: not run separately. D7: NOT RUN.
- Low power ON repeat on N10000: D5 one load (31 -> 46) at 856 ms, gap 259 ms; D1 no load. Not run on N600.
- Raw files `r2-*.json` in `%TEMP%\risu-b715\349-phone-chatui\run1`. No screenshots.

### R3 #185 sheet drag-down (S1, S2, S5), CDP touch on `[data-part="chat-sheet-handle"]`

Row text (CHORE-726 device checks; inventory A1): S1 handle drag follows the finger and the scrim fades, release under a third springs back, past a third or a flick closes and focus returns to the opener; S2 no flash or entry replay on release; S5 long press opens the action sheet, lifting keeps it open, a later tap on the scrim closes it.

- + menu ("Tools", 278 px, a third = 93 px): slow 60 px drag, 3 reps: translateY followed the finger; `--sheet-drag` 0.027 -> 0.216, scrim opacity 0.55 -> 0.431; sprang back by about 330 ms (3/3). Slow 140 px, 3 reps: closed within 350 to 400 ms, focus on `chat-composer-plus` (3/3).
- Flicks (one-move 70 px): rep 1 (69 ms, about 1.0 px/ms) closed with focus on `chat-composer-plus`; reps 3 to 5 (113 to 121 ms, about 0.6 px/ms) sprang back; rep 2 produced no output. Earlier three-move 60 px flicks (177 to 250 ms, about 0.3 px/ms) all sprang back. The velocities were set by CDP round trips, so this is not a controlled set of five flicks above 0.5 px/ms: a closing flick above 0.5 px/ms was seen once in four usable runs, and the 0.6 px/ms runs did not close.
- S2: `getAnimations()` after release listed only the 200 ms `opacity` and `transform` release transitions (plus a finished 120 ms `jump-latest-in`); `sheet-in` appeared only right after opening. No entry replay on release in any run.
- S5: long press 650 to 900 ms on a message body, 3 reps: the "More actions" sheet stayed open at +50, +300 and +900 ms after lift; a scrim tap (checked by `elementFromPoint`) closed it (3/3). The guard `hold` verb was not used (see deviations).
- Message action sheet handle: 60 px sprang back, 140 px (a third = 138 px) closed; focus ended on `BODY` (no opener element).
- "This chat" sheet NOT RUN (time). S6 TalkBack NOT RUN. No screenshots (state read from the DOM).

### R4 #186 and #158 motion rows D11, D12, D14 on C664 N10000 message 9998 (alternates)

Row text (inventory A0, `device-rows-final.md`): D11 reduced motion On, drags past a third show a commit-fade of about 120 ms; D12 low power On with reduced motion on Follow system shows commit-in-back/forward 120 ms; D14 low power On, a short drag released under a third gives one transform transition of 120 ms with ease-spring.

- Low power and reduced motion were set by the `risuChatShell.*` localStorage keys plus a reload (run 1), not through the Settings screens; run 2 set them through the new Settings screen.
- D11: 3 left and 3 right drags (150 px) all committed; each showed `commit-fade` 120 ms linear (plus `commit-mark` 1400 ms); `data-commit` present 121 to 143 ms in 5 of 6 runs and 1168 ms in one. The new body appeared 549 to 683 ms after release (heavy message re-render). Met 6/6.
- D12: `commit-in-forward` (left) and `commit-in-back` (right), 120 ms linear, 6/6; `data-commit` present 132 to 154 ms. OS `animator_duration_scale` 1 (read through the guard).
- D14: 3 drags of -60 px: no commit; computed transition `transform 0.12s cubic-bezier(0.34, 1.3, 0.64, 1)`; one running 120 ms `transform` animation; translateX back to 0 within about 150 to 230 ms. Met 3/3 (the easing was not matched to a token name).
- Side effect: message 9998's displayed alternate went 10000 -> 10003 -> 10000 during D11 and again during D12. Screenshot `r4-00-sidebar.png`.

### R5 #158 M2 (.bin export key names), run 2

Row text: export a `.bin` and record that it contains neither `risuChatShell.lowPower` nor `risuChatShell.reducedMotion`; key names only; record NOT RUN if it cannot be inspected safely.

- Low power ON and Reduce motion On set through the new Settings screen. Backup via Settings > Backup & Files > Make a backup > `.bin` > Everything; the app showed its "leaves out data only this app uses" warning, then the Samsung save picker. `pick --id android:id/button1` then `tap` saved the file.
- The file name could not be typed to `c349-m2` (the guard has no verb that types into a native picker field and coordinate taps on a picker are forbidden), so the picker's default `local-20261207.bin` was used. See the incident below.
- Pulled (7,398,739 bytes; header `coldstorage_`). Literal ASCII scan on the PC (counts only, no values): `risuChatShell.lowPower` 0, `risuChatShell.reducedMotion` 0, `risuChatShell` 0, `lowPower` 0, `reducedMotion` 0; control strings `coldstorage` 5, `C664` 10. First-64KB entropy 4.4 bits/byte, so parts are compressed and the scan proves only that the names are absent from the plain parts; compressed parts were not decoded. Criterion "contains neither key name": not found in the scanned bytes.
- The `.rtb` export carries `reducedMotion` by design (`sideStoreConfig.ts`, inventory A3); not asked here and not run.

### R6 #158 M6 (low power on a long chat), C664 N600

- 5 older/newer scroll pairs (CDP touch, 1200 px at 3000 px/s) plus one mock-streamed send each: low power ON: longtask count 9 max 88 ms during scrolls, 1504 frames, max rAF gap 117 ms; stream longtasks 227, 112, 525, 110, 64, 74, 113 ms (max rAF gap 501 ms). Low power OFF: 7 longtasks max 99 ms, 1486 frames, max rAF gap 84 ms; stream longtasks 221, 164, 97, 61, 71, 112 ms (max gap 234 ms). No crash, no jump; the new reply was appended below while the list was scrolled up. Numbers are soft (MC-7895) and from the phone only.

### R7 #210 agent-side leftovers, C664 N10000

The original #210 row list was NOT FOUND (the issue says only "finish the owed phone checks"); the runner used the leftovers named in the inventory (C2) as rows.

- (a) DV-B3-3 near step: interpretation uncertain (the row text was not in the brief); the fixture has no `<details>` block (`document.querySelectorAll('details').length` = 0) and no step control was seen. Near jumps 1 -> 6 and 6 -> 11 from the "Go to message number" sheet landed with row 6 at 383 px and row 5 at 261 px (jump to 6) and row 10 at 261 px (jump to 11; the target row is not in the raw sample); the sheet closed itself.
- (b) DV-C6 stream with the scrubber: keyboard down: scrubber rect l339 t56 w44 h566, opacity 0 at rest and 1 while scrolling. Keyboard up (composer tapped after the send; `visualViewport.height` 445): transcript height 358, scrubber h237 (bottom 293, inside the 358 px host), opacity 1 while scrolling and 0 idle, focus `chat-composer-input`. A CDP tap on Send blurred the composer in the first run.
- (c) In-chat search `amber`: counter `1 / 5,000`; Next x5 then Previous x5: landed row top 285 px from the list top in 10 of 10 steps (Next x5, Previous x5; raw `r7-c-find.txt`; host height 687, a third = 229; the sample before stepping, row top -92, was the start; the run 2 summary says 9 of 10, the data file shows 10 of 10). The "0 to one third of the host height" bound is the runner's operationalisation of the maintainer-visual row "the message lands in the upper third", not a bound written in the row. Criterion as operationalised: not met in all 10 steps. Screenshot `r7-c-02.png`.
- (d) Jump sheet: message 5000 landed at row top 405 px after 1533 ms (stable to 3136 ms, 100 mounted rows); message 1 landed at 112 px (negative index row at 21 px) after 1115 ms (52 mounted). Sample timing includes CDP round trips.

### R8 #176 7f click race and 7e restart, C664 N30

Row text (devbatch32 V6, inventory D1): with a delayed reply pending, tap an arrow and immediately re-tap it; pass: no extra generation request beyond one per intended press, the counter is consistent, no wrong sibling selected; if the race cannot be provoked in 5 attempts: NOT REACHED.

- Mock `--delay-ms 8000`. A reply and a reroll produced a sibling pair (2 / 2). Five double-tap attempts on Previous/Next while a send was pending (R8a to R8e) and one on Previous after the reply landed (R8x, no pending send, no POST) (second tap about 360 to 560 ms after the first start, because CDP tap duration is included, so "50 ms apart" is approximate): every pending attempt produced exactly one POST (the send) and no POST from an arrow tap; the counter did not change during a pending reply and changed 2/2 -> 1/2 after a pair of Previous taps once the reply landed (the runner's criteria line says "single", its attempt log says "pair"). The stale-row race (row changed between render and click) was not provoked: NOT REACHED. Arrow taps during a pending reply appeared to have no effect; cause not examined.
- 7e restart: snapshot before (message 30 `1 / 2`, message 36 `1 / 1`), 60 s idle, `am force-stop`, relaunch (new pid), snapshot after: same counters and texts; only the mounted window differed (28 against 31 rows). Same state.
- The "upgrade with alternates present" half of the tracker row has no source row (NOT FOUND) and was not run; per-send cost (D-B1) is STALE in written form and was not run.

### R9 #1466 / #1484 mirrored preset field `reasoningEffort`, then close Settings

Row text (PR #1482 and #1484 issue): change a mirrored preset field such as `reasoningEffort`, close Settings, record whether chat rows rebuilt or not.

- In a visit before the measured ones the active preset's model was changed from Custom API to OpenAI GPT 5.5 (nothing sent); Parameters then rendered Reasoning Effort (None, Low, Medium, High, XHigh; start Low). Screenshots `r9-04.png`, `r9-05.png`.
- Method: tag every message row (31 `.chattext` and 31 `[data-part=chat-message-body]`) with `data-r9tag`, keep node references, Settings > Models & presets > Parameters, tap a segment, close Settings, wait 2.5 s, count tagged nodes still in the document and connected.
- Light card C664 N30, 3 reps (Low -> Medium -> High -> Medium): 31 of 31 rows still tagged and connected (not rebuilt) in all 3; longtasks after the close tap 4 to 5 tasks, max 185 to 228 ms, last ending about 3.1 s after the tap (including the sidebar close).
- Heavy card C664 R1 (script card), 3 reps (Medium -> High -> Low -> Medium): 31 of 31 rows survived in all 3; longtasks max 248, 266, 256 ms, last ending about 3.1 s.
- Control (Display & reading > Text Outlines toggled twice, each followed by a close, on R1): 0 of 31 rows survived (rebuilt, as the key is not inert or live); longtasks max 593 and 489 ms.
- Restored: model back to Custom API (URL and request model read back unchanged), Reasoning Effort Low (screenshot `r9-08.png`). Whether rows rebuild for a combined change was not measured. The "heavy" card here is the fixture's script card (R1: ten regex scripts and a Lua trigger), not the 80 KB-CSS HEAVY1462 card of the #1466 runs, so numbers are not comparable with MC-8913.

## Incidents and cautions

1. Overwritten file in `/sdcard/Download` on the playground phone (run 2, R5): the picker's default name `local-20261207.bin` already existed (listed at 340 MB, 7:52 PM among several `local-2026120x.bin` backups); the save replaced it with the 7.4 MB export without a replace prompt, and the runner then deleted the new file by exact name as the brief says. The earlier content of that name is gone from the phone. The phone is a playground phone, but the origin and content of the overwritten file are unknown (its 7:52 PM time and the 8:00 and 8:04 PM `(1)` and `(2)` siblings suggest same-day exports by other sessions on this pool); lane A should ask the owning sessions before treating the loss as harmless. The other `local-*.bin` files were not touched. The brief's rule was "stop if the picker route is refused", and the runner went on with the default name instead of stopping; the lesson for later briefs: a native save picker must not be allowed to choose the name, so give the export a unique name another way or run the row with a pre-listed free name.
2. Guard refusals in both runs were the runners' own call shapes (exit 2 swallowed `--`, exit 6 `locate-css` misses on elements wider than the viewport, exit 7 `file-chooser` NotReadableError on `/sdcard/Download`, exit 97 on one mis-shaped `pick`, exit 99 on a stale locate); none was exit 89, 92, 93 or 95, PICK-LOCK was never set, and no input was sent after a failed locate without a fresh successful one. No input landed in another app; no secret field was read.
3. Hand-over between the runs: run 1 reported removing its `risuChatShell.*` localStorage keys, but run 2 found `enabled` = '1' and `lowPower` = '1' at its start, so run 2's low power baselines start from that state. Run 1 left an empty `files` folder under `/sdcard/Android/data/io.github.yor42.risutanium`; run 1 used script `.click()` for two import confirmations; run 2 switched "New Settings screen (preview)" on and off (readback false).
4. Settings and state left changed on the phone (synthetic): the imported fixture library, the personas Ann and Bea, new messages and rerolls in N600, N10000, N30 and R1, and `risuChatShell.reducedMotion` stored as `system` instead of absent (same behaviour); Text Outlines was toggled twice without reading its start value. The phone's reset obligation is not owed (clean end census).

## What stays open (for lane A)

- NOT RUN or not reached: #205 D3, D4, D6, D7; #185 S6 and the This chat sheet; #186 W5, W6; #158 M5; #210 TalkBack, felt haptics and the OS edge gesture, and the unlisted original rows; #176 stale-row race, D-B1 per-send cost (needs a re-scope) and the upgrade half (needs a definition).
- Findings that may deserve their own tickets (lane A decides): the in-chat search landing at 285 px in 10 of 10 steps (above the runner's one-third bound of 229 px) on this build; the unmeasured-height `scrollHeight` jumps on a fresh chat that moved the anchor by up to about 1050 px; the persona tab label and `aria-checked` mismatch after choosing Bea; guard `swipe` and `hold` cannot locate message-list elements whose right edge is 411.4 against `innerWidth` 411.
- Off-repo evidence (screenshots, per-trial JSON, helper scripts) stays in `%TEMP%\risu-b715\349-phone-chatui`.
