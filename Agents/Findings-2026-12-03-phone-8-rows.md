# Findings: phone 8 owed rows (Studio scripts SC-11/SC-12, #1220, Iris I0/I1/I2 and L1..L8, #751 D-3/D-4/D-8), NORMAL build

Date 2026-12-03. Session: phone-8-rows (phone device session 8, orchestrator; one `sonnet-coder` runner per phone dispatch, one at a time, observations only; two PC runners and one mock builder). Refs #751, Refs #1240. No closing keyword: the other tickets whose rows ran (#708, #1220, #1216, #1217, #1236, #1227) are closed and are not referenced with a keyword. No application code changed.
Raw files stay in `%TEMP%\risu-phone-8\` (not committed): runner results `g1-result.md`, `g2a-result.md`, `g2b-result.md`, `g3p-result.md`, `g4-result.md`, `g3pc\g3pc-result.md`, `g2pc\g2pc-result.md`, `mock\mock-result.md`, the briefs, the guard log `run\adb-commands.log`, the start/end census and reset evidence in `run\`. Screenshots are in `%TEMP%\risu-phone-8\shots\` (prefixes `g1-`, `g2a-`, `g2b-`, `g3p-`, `g4-`, `g3pc-`, `g2pc-`); none are committed.

Judgement scale used below: PASS (the row's own clause was observed to hold), FAIL (observed not to hold), NOT RUN (with the reason), OWED (a feel or real-hardware clause only the maintainer can judge). The runners recorded observations only; every judgement here is the orchestrator's.

## Build, device, lease

| Item | Value |
|---|---|
| Source | origin/main `f30479a533989d65f8b4366eb8f38068928bc56d` (merge of PR #1243, the Iris design pass) |
| Build | `build-apk.ps1 -Kind release` in a scratch worktree (detached HEAD, `node_modules` junction, gitignored generated Android files copied in); `commit.head` as above, `dirty: false`, verdict pass |
| sha256 unsigned | `3BCD40CBFBA45B53723EB1E1BC5514BA56389746CF61B71DF31A9805E6255D45` |
| sha256 signed (test key `69c387cd...9aaf`, `sign-install.ps1`; not the release key; a test build) | `59e91e9b9d9f7a64607a417964176267094669a85ebc4af74e2a49641ced6a14` |
| Install | `sign-install.ps1`, then helper `start` with the signed hash: guard log `apk-readback ... match=yes` |
| Device | phone 1, SM-N960N, serial `29f3cde9193f7ece`, Android 10, viewport 411x773 CSS px, DPR 2.625 |
| Leases | `p8-build2` (android-build, released after the hash was recorded); `p8-phone2` (phone 1, ports 6270-6309). A first phone lease `p8-phone` was lost (see Deviations) and lapsed |
| Reset | helper `start` at the first dispatch (fresh profile; the app showed the first-run wizard); helper `end` after the restore dispatch (g4); `needsReset false` at the end |
| Network | `net-status` `wifi_enabled=off associated=no validated=no` at the start and at the end of every dispatch and after the last one; no `reverse` or `forward` of mine left over |
| Thermal | battery temperature 30.5 to 31.6 C throughout, level 100, USB powered; no thermal stop |
| PC rows | Chrome 1249x1221, DPR 1, via `chatshell-cdp/launch-chrome.mjs` (proxy and host-resolver belts read back before navigation), production dist served by `server/node/server.cjs` from a scratch cwd |

## Deviations (named)

1. A first build of origin/main `34fc4829b` was made before lane A's plan change (wait for #1243) and superseded. Its output folder `apk-out` was deleted when the rebuild started; that was a mistake (raw run files should be kept) and is recorded here. The PC D-3/D-4/D-8 leg (G3 PC) ran on the production dist of that first build, before #1243; it has no Iris content and the theme-pack code it probes is unchanged by #1243. The PC Iris rows (g2pc) ran on the f30479a53 dist. The phone rows all ran on the f30479a53 APK.
2. The first phone lease token was lost: a `Set-Content -NoNewline` write with a positional argument wrote nothing, so lease `p8-phone` could not be renewed or released. I waited about 29 minutes for it to lapse and re-acquired as `p8-phone2` with the token file read back at 34 bytes. No phone command ran under the lost lease.
3. Runners were registered as `sonnet-coder` (the policy's device route), one device track at a time.
4. G1 built the mixed-list and unknown-effect fixtures by replacing `HTMLInputElement.prototype.click` in the page so the app's own Import Character flow received one JS-made File; there is no UI path to a V1 row followed by a Lua row, or to an unknown effect type. Selects were changed by setting `select.value` plus a DOM `change` event, not a native popup. IME composition is CDP `Input.imeSetComposition` (synthetic, labelled), not a real keyboard.
5. G2a's first adb wrapper bound the first adb word to a parameter: six calls were refused by the guard (exit 97), nothing was sent.
6. The Iris tool-call rows used a scratch scripted mock (`mock-tools.mjs`, built by a separate runner, scratch only, not committed) on 127.0.0.1:6251 with a Custom API endpoint and the throwaway key `P8-throwaway`. A model reply quoting the lorebook is therefore scripted: I1-5's real-model part is NOT RUN by design.
7. The web build has no plain-fetch toggle (the `usePlainFetch` setting is declared but nothing reads it), so for the PC Iris rows the Node server resolved `mock.test` through `/proxy2`; a scratch `dns.lookup` preload mapped that one host to loopback. No external host was contacted (the proxy refusal log held only Chrome background hosts and the app's first-run fetches).
8. Stale refusal: the sheet is modal and a card is dropped when it closes, so a by-hand edit between propose and Apply could not be made. The refusal was reached through a second pending card whose snapshot the first Apply made stale (see Stale refusal).
9. G3 PC used a synthetic pack (`G3PC Probe`, built from the manifest shape in `packBuilder.ts`) because the shipped Terran Eclipse pack has no animation; the shipped pack was probed on the phone.
10. Heavy-run slot A (`%TEMP%\risu-b715\fullrun-slot`) is still held by this session: the auto-mode classifier refused removal of the slot folder twice, and I did not work around it. It needs the maintainer or lane A to release it.

## G3: #751 D-3, D-4, D-8

Probe (all rows): computed `animation-duration`, `animation-iteration-count`, `animation-name` of the first `[data-part="chat-message-avatar"]`, computed `backdrop-filter` of the surface header, `documentElement.className`, `data-low-power`, `matchMedia` reduced-motion and reduced-transparency, count of `style[data-theme-pack]`.

### PC leg (CDP, synthetic pack `G3PC Probe`: avatar `1.2s infinite alternate` animation, chat-header `blur(24px)`)

| step | avatar | header blur | root class | data-low-power | mm motion / transparency |
|---|---|---|---|---|---|
| D4-0 baseline (Follow system) | 1.2s / infinite | blur(24px) | "" | none | false / false |
| D3-1 Reduce motion On | 1e-05s / 1 | blur(24px) | `rm` | none | false / false |
| D3-2 Reduce motion Off, OS reduce emulated | 1e-05s / 1 | blur(24px) | `rm-off` | none | true / false |
| D3-3 Follow system, emulation cleared | 1.2s / infinite | blur(24px) | "" | none | false / false |
| D4-1 Low-power mode on | 1.2s / infinite | none | `nexus-low-power` | "" (present) | false / false |
| D4-2 Low-power mode off | 1.2s / infinite | blur(24px) | "" | none | false / false |
| D8-1 Low power off, OS reduced-transparency emulated | 1.2s / infinite | none | "" | none | false / true |
| D8-2 emulation cleared | 1.2s / infinite | blur(24px) | "" | none | false / false |

Anomaly: the very first probe (D3-0) was taken with the Settings screen in front and read avatar `none`, header `none` although the pack style existed; the chat sheet is not applied while Settings is in front (the pack's per-surface sheets toggle their media). It is not a baseline; D4-0 and the post-install read (1.2s / infinite / blur(24px)) are.

- D-3 PC: JUDGEMENT PASS. Reduce motion On collapses the avatar animation to 1e-05s / 1 with `html.rm`; Off with an OS reduce preference keeps `rm-off` and also 1e-05s / 1 (the pack rule wins over the explicit Off here, as read: the OS emulation was reduce); Follow system with no OS preference restores 1.2s / infinite.
- D-4 PC: JUDGEMENT PASS. Low-power mode sets `html.nexus-low-power` and `data-low-power=""` and removes the header blur; off restores it. The avatar animation is unaffected by Low power in this pack.
- D-8 PC: JUDGEMENT PASS. OS `prefers-reduced-transparency: reduce` removes the header blur without any root class; clearing the emulation restores blur(24px). Not run on the shipped pack on the PC (covered on the phone).

### Phone leg (Note 9, Terran Eclipse selected from Display & reading, real viewport, `style[data-theme-pack]` count 6 in every row)

| step | surface | backdrop-filter | root class | data-low-power | mm transparency |
|---|---|---|---|---|---|
| Low power off | chat | chat-header blur(12px) | "" | none | false |
| Low power on | chat | none | `nexus-low-power` | "" | false |
| Low power on | home | home-topbar none | `nexus-low-power` | "" | false |
| Low power on | studio | studio-header none | `nexus-low-power` | "" | false |
| Low power off | home | blur(12px) | "" | none | false |
| Low power off | studio | blur(12px) | "" | none | false |
| Low power off, OS reduced-transparency emulated | studio / home / chat | none / none / none | "" | none | true |
| emulation cleared | chat | blur(12px) | "" | none | false |

- D-8 phone: JUDGEMENT PASS. All three shipped surfaces (chat-header, home-topbar, studio-header) show blur(12px) normally and none under Low power and under emulated reduced-transparency; the phone reports reduced-transparency false natively.
- D-4 phone: JUDGEMENT PASS for the blur removal on all three surfaces. The avatar-not-stopped half is not observable on the phone: the pack animates nothing (avatar `none` throughout).
- D-3 phone: NOT RUN. The six `style[data-theme-pack]` sheets of Terran Eclipse contain no `@keyframes` and no `animation` declaration, so there is no animated element to probe; the native file picker cannot be driven, so no synthetic pack was tried. The PC leg above covers the rule. OWED only if the maintainer wants an animated pack on the phone.
- Observations: `chat-header-back` opens the sidebar rather than Home on this build; a chat probe taken while Settings is in front reads `none` (media toggled), as on the PC.
- Restored and read back: Low power off (stored as explicit `0` rather than absent), Reduce motion Follow system (never changed), pack None, New Settings screen off, Studio off.

## G1: Studio scripts SC-11 and SC-12, #1220

Studio scripts form at 360 px (CDP metrics override 360x773, DPR 2.625, cleared and read back 411/773/2.625). Fixtures: P8-Scripts (app UI), V1 rows added by the form's Add buttons, mixed and unknown lists by importing a synthetic card JSON (deviation 4), module P8-Mod (app UI).

- SC-11 (1) overflow and reach: JUDGEMENT PASS. V1 list with two open rows: form 323/323, document 360/360, body 360/360, no out-of-bounds control (only zero-width live regions); empty list 328/328; mixed list 323/323. All listed controls were reached by touch except the type select, whose rect was read but not opened natively.
- SC-11 (2) tap sizes: JUDGEMENT PASS. Every row action, type select, condition add/remove and effect add/move/remove measured 44 CSS px high; the buttons are also 44 wide, the selects and fields wider (116 device px high at 2.625): chips 95.5/83.5/103.4 x 44, V1 Add 74x44, row toggle 177.5x44, Move up/down/Delete 44x44, name/type 305.5x44, condition/effect selects 44 high, Value textareas 288x80. On a row whose header wraps the "Starts with script code..." note the three action buttons are 44x104. The CharacterJS Find and Edit full screen buttons (32x16) are outside the row's scope list and below 44.
- SC-11 (3) IME: JUDGEMENT PASS on a synthetic composition; real-keyboard composition NOT RUN. Active IME read as Gboard (`LatinIME`; Samsung HoneyBoard and `svoiceime` also installed; whether Gboard has a Korean layout enabled was not checked). Condition value (a textarea, no Enter handler): Enter during composition did not commit (history count 17 before and after), blur committed once (18). Row name (input with an Enter handler): Enter during composition recorded `isComposing:true` and did not commit (18 and 18); after the composition ended, Enter committed (19); blur committed (20). The synthetic Enter has keyCode 13 with `isComposing` true, not 229, so the code's `isComposing` branch was the one exercised.
- SC-11 (4) Move up/down: JUDGEMENT PASS. Rows reorder and carry their own content (P8-A/P8-B swap and back); effects reorder both ways (E1/E2 with a stray blank effect created by an accidental tap, recorded in G1's incidents).
- SC-11 (5) drag handles under touch: JUDGEMENT PASS. The row and effect drag handles are in the DOM with `display:none`, rect 0x0 (`pointer:fine` false, `pointer:coarse` true on this phone; the handle class is `hidden ... [@media(pointer:fine)]:flex`). A 20-step touch swipe from the row header left the order unchanged and History count unchanged (20 before and after). The swipe could not start on a handle (no box), so it started on the header area.
- SC-11 (6) delete toast Undo and D16: D16 JUDGEMENT PASS; Undo JUDGEMENT PASS on 2 of 3 runs, with one observed lag (Finding 5). On the mixed list [R0, R1(triggerlua first)], Delete on R0 and Move up on R1 both left the list unchanged, wrote no History entry and showed the `role=alert` line (323x60, red, 3 lines) "This change would turn the list into another script type, so it wasn't made. Use the script type buttons to change it." (matches `studioScriptsModeWouldChange`). Delete on R1 was allowed with a `Removed "R1"` toast; my Undo tap came after it expired, so that specific Undo was not exercised. Add/Delete/Undo on P8-Mixed twice restored the row at once ("Trigger restored", History "Deleted item restored"). One earlier run on P8-Scripts showed the on-screen list still without the restored row after 3 s while History said restored; leaving and re-entering the form showed it. Not reproduced in two repeats: a finding (below), not a fail. The first Undo touch of the run missed by about 1 px and the toast then expired.
- SC-12 (1) no overflow, no classic link: JUDGEMENT PASS. Character scripts (V2, V1 empty, V1 mixed, unknown list) 323 or 328 / document 360, no "classic" button; module scripts kind 328/360, no classic button; character Background HTML: document 360/360, no scripts form, no classic button. The module Background HTML kind still shows "Open in the classic editor" (205x44) plus a token line and a `{ }` chip; SC-12's handoff says that link stays and belongs to #709, so it is not a defect here. The Lua body of the scripts form was not opened.
- SC-12 (2) unknown effect: JUDGEMENT PASS. Each of two `v2FutureVersionType` effects shows a 275x69.5 row reading `"v2FutureVersionType" isn't an effect this app knows, so it doesn't run. It is kept as it is.` (3 lines, fully visible at 360 px) with a 44x69.5 "..." menu offering Insert above, Paste above, Move up, Move down, Copy, Delete. Move down and Move up each wrote a History entry ("Changed effects of P8-UE"); Delete wrote a third entry (label not read). Which of the two identical rows moved is not visible except through History (the `marker` field is not displayed).
- SC-12 (3) Background HTML field: JUDGEMENT PASS. The character's "Background Embedding" field has Find, Preview and Edit full screen only: no CBS chip or insert button.
- #1220 (1) ninth-chat eviction toast: NOT RUN. Eight chats with persisted vectors need the memory embedding model (default "Multilingual E5 Small (CPU)", a download, no network) or a Custom OpenAI-compatible embeddings endpoint (the mock serves chat completions only), plus nine indexed chats; the only other route is hand-written store files, which the brief forbids. Missing: an offline embeddings endpoint or model files.
- #1220 (2) hybrid description text: JUDGEMENT PASS. It sits in the ChroMemory modal's Index tab (the tabs are "Last send" and "Index"; the #1220 handoff's "Search tab" does not exist), under the unchecked "Search by meaning too": "Also rank older messages by how close their meaning is to what you just wrote, using your memory embedding model. A send waits up to 1.5 seconds for this, then falls back to keywords only. Meaning vectors are saved on this device for the 8 chats updated most recently; any other chat is rebuilt when needed, which uses your embedding model. Applies to all chats." Rect 328x160 (8 lines), no clip, modal body scrollHeight = clientHeight 466.
- #1220 (3) backup confirm line: the with-vectors line is NOT RUN (no vectors can be made). Without vectors the confirm reads `Save a RisuTanium backup (.rtb)? Only RisuTanium can restore it. To move your data to upstream RisuAI, use "Save Backup Locally" instead.` with NO/YES and no extra line, as expected; I tapped NO and no file was written.
- Restored and read back: Studio (preview) off, Show Menu Hypa Modal off, Show Unrecommended Settings off, Show Deprecated Trigger V1 off, Long Term Memory Type None. Not restored: the first-run language (English chosen in the wizard of the fresh profile) and a stored `ltmEngine=false` where the key was absent (no UI path restores an absent key).

## G2: Iris I0, I1, I2 and L1..L8

Settings changed and restored are listed under Housekeeping. Iris used the auxiliary model, set to the mock's Custom API endpoint.

### I0 (risuaccess approval hardening, 360 px)

- Lua call (character name of 5,000 `N` as the target id, `code` = 102,400 chars of `-- p8 lua line!` x 6,400): the dialog appeared 379 ms after Send (page MutationObserver; includes the mock round trip and planning). Dialog 358.5x574.7; the target name is clipped in the middle with "..."; the manifest box ("code: 102400 chars, 6401 lines, overwrite / lowLevelAccess: off / total: 102400 chars / risu-set-character-lua-script") begins at y 546.7, partly inside the scroll container (client height 387, scroll height 835); "Show all" starts below the fold (y 1053.9) and is reachable after two swipes (max scrollTop 448). Allow once and Deny stayed inside the viewport in every reading (bottom 757.3 of 773). "Show all" expanded in 157.5 ms to a scroll height of 146,094 with the dialog rect and the buttons unchanged. Denied.
- Near-cap call (`risu-set-character-info`, description 2,000,000 + greeting 2,000,000 + replaceGlobalNote 2,000,000 + backgroundEmbedding 1,990,000 = 7,990,000 against the 8,000,000 cap): dialog in 880 ms, same rect, manifest per field with totals, clipped previews. "Show all" produced a body of 8,021,191 chars, seen 3,288 ms after the tap, and the page still answered CDP. The expanded rects and button positions were not read (a rect read failed); a screenshot was taken and not examined. Denied.
- Every I0 dialog was answered Deny; no write was applied.
- A first Lua call on a character whose trigger type was V2 showed no dialog: the chat showed "Tool 'risu-set-character-lua-script' Called" after 0.46 s and the model got a result. I did not read the tool result text. Reading the planner suggests the Lua tool refuses a character whose first trigger script is not Lua; that is an inference, not an observation. The dialog appeared after the character's trigger type was changed to Lua through the app.
- JUDGEMENT I0: PASS for the clipped action name, the manifest being visible before "Show all", scrolling, and Allow/Deny in view, at 360 px (the Lua and the near-cap calls; no 411 px dialog reading exists); the 8M call completes its expansion without freezing the page. NOT READ: expanded near-cap rects and button positions, the Lua tool's refusal text. NOT RUN: a 5,000-cp entry name inside the call (the 5,000-cp name appears only as the target character name). Finding 6 below (a tap meant for "Show all" hit Deny).

### I1 (Iris opener, read-only; the L-rows supersede the baseline look clauses)

- I1-1 (360 px, shell preview and Iris on): handle `[data-part=chat-iris-handle]` (aria-label "Open Iris") 300,56,44x44 in `chat-floating-actions`; Back 8,1.6 and the "This chat" menu 308,1.6 (44x44 each); no header control intersects the handle. With the Iris setting off (read back false) the handle and the column are absent. JUDGEMENT PASS.
- I1-2 (real 411 px, sheet open, composer tapped by adb): `visualViewport.height` 773.3 to 485.3; the composer textarea (y 419.8, h 57.5, bottom 477.3) is above the keyboard; typed text arrived through the active Korean layout ("hello" became "ㅗ디ㅣㅐ"); Send worked and the mock reply showed. Newest-line visibility was not measured here; L5 measured it. JUDGEMENT PASS for the composer clause; the newest-line clause FAILS under L5.
- I1-3 Back: Back with the sheet open closed it and left the chat shell. Back during a running reply (20 s mock hold) closed the sheet without alert; after the hold elapsed and the sheet was reopened, the question and any reply were absent. JUDGEMENT PASS.
- I1-4 Stop: Stop removed the typing state in 48.5 ms (page stopwatch); the question was not in the conversation afterwards; no alert text read. JUDGEMENT PASS.
- I1-5 (mock, not a real model): model line "Model: Custom API"; the lorebook ask got a scripted reply quoting the entry (quotes it by construction, not because the app read it) with no approval dialog; the skill ask showed one Iris line "Loading the skill." plus the follow-up "done" after an `iris-read-skill {name: cbs-basics}` call (no separate skill-load row or label; the skill text was not read); conversations are per character (P8-Scripts showed only its own lines, P8-Iris kept its own); "Delete all Iris conversations" (confirm text names every character) emptied both. JUDGEMENT PASS for the mocked parts; the real-model quote and the skill's actual effect are NOT RUN by design.

### I2 (propose-then-apply)

- I2-1 card readability (360 px, dark): card "Iris suggests changes to P8-Iris", rows Description and Creator's Comment (English), size lines ("Before: 38 characters, 1 lines. After: 1200 characters, 1 lines."), Before/After blocks, the long After collapsed with "Show more" (76.3x44), link warning "Adds links to outside sites: img.p8-example.invalid, cdn.p8-example.invalid". Card x16 w323, card scrollWidth 322 = clientWidth, list 355/355, document 360, overflowing children 0; Apply 68.7x44 and Discard 80.8x44 inside the list above the composer. Behaviour JUDGEMENT PASS; the look is OWED (screenshots g2b-09..11). Finding 1: the shell's handle (300,56,44x44) is drawn above the sheet and covers the right end of the description After text.
- I2-2 Apply then Undo, Studio ON but closed: Send went disabled and Apply disappeared within the observed window, then Send re-enabled ~128 ms later with "Applied. Undo it in Studio > History." and a Note "Applied to P8-Iris: Description, Creator's Comment (English)". Studio History lists two steps, one per field; Undo restored the description to the exact old 38-character text; the creator notes were read through the next proposal's Before ("P8-NOTES-OLD synthetic creator notes.", 37 chars). JUDGEMENT PASS. Studio OFF: the outcome reads "Applied. To undo it, turn on Studio in Settings > Display & Audio and open History." Matches the row literally, but in this build the "Studio (preview)" switch is under Settings > Accessibility and none was found under Display & Audio (Finding 4).
- I2-3 soft keyboard with a pending card (real 411 px): composer 12,419.8 above the keyboard top (485.3); with the list scrolled to its end Apply (28.8,338.3) and Discard (105.4,338.3) bottom at 382.3, above the keyboard. Send is disabled only while an Apply is in flight (typed text with a pending card: enabled). First Back hid the keyboard with the sheet and card kept; second Back closed the sheet; reopening showed no card and no Note line. JUDGEMENT PASS. (The in-flight window was ~128 ms, the longest observable.)
- Discard: PROPD card removed and "Note | Discarded the suggestion for P8-Iris: Creator's Comment (English)" appended. JUDGEMENT PASS.
- Stale refusal: Apply on card B applied; Apply on card C then read "Not applied: Description changed after Iris suggested this. Nothing was changed." and a matching Note. JUDGEMENT: refusal behaviour PASS via a different route; the by-hand-edit route is NOT RUN (deviation 8).

### L1..L8 (Iris design pass #1227; objective layout points judged, feel clauses OWED)

- L1 (dark, 360): handle 300,56,44x44; header menu 308,1.6,44x44; no intersection; topmost element at the menu centre is the menu and at the handle centre the handle; the menu tap opened the "This chat" sheet. At scroll top the first message's "More actions" (295,58,44x44) intersects the handle, and `elementFromPoint` at its centre returns the handle. JUDGEMENT: header menu tappable PASS; "first message controls reachable at scroll top" FAIL (Finding 1).
- L2 (light): identical rects and the identical intersection; menu tap showed "Search in chat". JUDGEMENT: same as L1.
- L3 (dark, long chat, 27 message elements): the scrubber is opacity 0 at rest and 1 after a swipe; thumb 288,108,44x56, handle 300,56,44x44, so 8 px apart; no handle-thumb or handle-track intersection. JUDGEMENT PASS.
- L4 (find bar): bar 0,0,360x48.8 replaces the header; handle moves to 300,92 (column shifted 36 px) so it clears the bar; the keyboard came up with the find field focused. JUDGEMENT PASS (clears both rows).
- L5 (real 411, sheet open, keyboard up): composer above the keyboard and a 1.9 px focus outline rgb(111,127,200), but the list was not re-pinned: scrollTop 2035.4 of max 2324, the last child (a pending proposal card) bottom at css y 683.5 against a visible list bottom of 411.1, i.e. 272.4 px below the visible area; after the keyboard closed scrollTop equalled the max. JUDGEMENT: composer and focus ring PASS; newest line visible FAIL (Finding 2; the last child here was a pending card, so a plain text line may behave differently, not tested).
- L6 (card, dark and light): dark under I2-1; light PROPC card with Before/After for description and first message, link warning 297.5x52, Apply and Discard 44 high, card scrollWidth 322 = clientWidth 322, no overflow. Objective JUDGEMENT PASS; feel OWED.
- L7 (light, aux model Ooba): header "Model: Ooba"; the unsupported-model row 0,622.3,360x76.8, white background, inline-start border rgb(255,85,85) 3.8 px, text rgb(15,23,42); composer enabled, Send disabled. The shell's "Jump to latest" (296,629.3,48x48) intersects the row and covers the end of the word "model". JUDGEMENT: row present PASS; the overlap is a defect (Finding 3); feel OWED.
- L8 (novel view, dark and light): Close 263.3,16,80.7x44; Chat view 16,16,86.1x44; Log 267.9,576.6 (dark); name tag in `modal-title`; sprite 90,73.3,180x480; the input and Send appear only after advancing to the end (input 36.8,684.6,218.7x44, Send 263.4,684.6,65.2x44). Real 411 with the keyboard up: input 36.8,396.6,264.7x44, Send 309.5,396.6; the sprite is at y -214.7 (head above the viewport top), the same in light. The shell handle (351.4,56) and Jump-to-latest stay drawn over the novel view. The sprite image looked unchanged (compared by eye only). JUDGEMENT: rects recorded; the cut-off head and the overlaying shell controls are findings (Finding 3 and 7 in the list); feel OWED.

### PC CDP rows from the #1227 handoff (production dist of f30479a53, Chrome 1249x1221 DPR 1)

- Forced-colors (`Emulation.setEmulatedMedia forced-colors: active`): the handle (44x44) takes system colours: border 1px white on a black background, no shadow, keyboard-focus ring solid 3px rgb(26,235,255) offset 2px (22 Tab presses), against the normal-mode ring solid 2px rgb(111,127,200) (15 presses). Forced light: border black, background white, ring rgb(55,0,110). The sheet (opened with the keyboard) takes bg black, text white, a 1px white border on the controls bar (the header has none, 0px), the disabled "Send" in rgb(63,242,63), and a solid 2px rgb(26,235,255) ring on the action and close buttons and on the textarea. While the sheet is open `document.activeElement` stayed on the handle behind it (focus is not moved into the sheet in this probe; unverified whether that holds for a real modal open by touch). Emulation cleared and read back false. JUDGEMENT PASS (handle ring and sheet controls are visible under forced-colors).
- `html.rm` (typing dots while the mock holds a reply 8 s): the dots exist only in the novel view (the sheet's "Iris is typing" is a text line with no animation). Reduce motion Off or Follow system without an OS preference: three dots with `bounce 1s infinite running`, transforms changing between samples; Follow system with the OS preference emulated, and On: `html.rm`, animation-name none, `getAnimations()` empty, transform none at three probes, with the three dots still on screen. Restored to Follow system, emulation cleared. JUDGEMENT PASS (static under `rm`).

## Defects and findings (not fixed here)

1. The Iris handle covers the first message's "More actions" button at scroll top (L1, L2; rects intersect, `elementFromPoint` at the button centre returns the handle), and the handle also covers the right end of the proposal card's After text (I2-1).
2. With the soft keyboard up the Iris sheet list is not re-pinned to the newest line: the last child ended 272.4 px below the visible list (L5; the last child was a pending proposal card).
3. The chat shell's handle and "Jump to latest" are drawn above the Iris sheet and the novel view: "Jump to latest" overlaps and covers the unsupported-model row's text (L7); both overlay the novel view (L8).
4. The Studio-off Apply outcome names "Settings > Display & Audio", but the "Studio (preview)" switch is under Settings > Accessibility in this build (I2-2).
5. One occurrence of the Studio V1 list not showing a restored row for 3 s after the delete Undo (History said restored; leaving and re-entering showed it); not reproduced in two repeats (SC-11 (6)).
6. In the I0 dialog "Show all" starts below the fold; one tap meant for it hit Deny (the call was denied and repeated).
7. The novel view's sprite top is 214.7 px above the viewport with the keyboard up (head cut off).
8. Documentation: the #1220 handoff says "Search tab" but the tab is "Index"; the web build has no plain-fetch toggle (`usePlainFetch` is read by nothing).

## Owed rows left

- #1220 (1) ninth-chat toast and (3) the with-vectors backup line: need an offline embeddings endpoint or model files.
- #751 D-3 on the phone: needs an animated pack on the device.
- SC-11 (3) with a real keyboard (Gboard Korean or Samsung Cheonjiin); the Undo of the "Removed R1" mixed-list delete; the Lua body of the scripts form.
- I0: expanded near-cap rects and button positions, a 5,000-cp entry name inside a call, the Lua tool's refusal text; I1-5 real-model and skill-load display; the stale-refusal by-hand edit route.
- L6, L7, L8 feel clauses (maintainer-feel-owed): card look, unsupported-row look, novel-view controls, name tag, input with the keyboard, sprite.

## Housekeeping

- Installed on phone 1: the test-signed release build of `f30479a53` (hash above). Reset by helper `end`; the phone is released.
- Settings restored and read back (see the caveat below): Iris assistant off, New chat screen off, main model Anthropic Claude 4.6 Sonnet (request model `claude-sonnet-4-6`, Custom API URL cleared, the `127.0.0.1:6251` key removed), auxiliary model Google Cloud Gemini Flash 3 Preview, Studio off, theme colour scheme Default, theme pack None, Low power off, Reduce motion Follow system, New Settings screen off, Show Unrecommended off, Show Menu Hypa Modal off, Show Deprecated Trigger V1 off, Long Term Memory Type None, the "Risuai Access MCP" module not enabled globally, P8-Iris description and creator notes restored by hand through the character panel after g2b, "Delete all Iris conversations" confirmed in g2a (post-state read: both sheets showed only the intro) and again in g4 (post-state not read).
- Not re-read by g4: theme colour scheme, theme pack, Low power and Reduce motion (read back at the end of their own dispatches, g2b and g3p). Not restored: the 5,000-`N` character's trigger type (changed V2 to Lua through the app), the P8-Iris lorebook entry "P8-Lantern" and trigger changes, Studio History undo entries, first-run language (English), stored `ltmEngine=false`, 13 extra P8-Iris chat messages (and replies) from the long-chat row, the 5,000-`N` character and its chat lines, the synthetic characters P8-Scripts, P8-Mixed, P8-Unknown, P8-Iris, module P8-Mod and the imported module "Risuai Access MCP". The key chip said "2 keys" for the mock host and both were removed; I did not investigate why two. The Anthropic model hides the URL and request-model fields, so the cleared values were read just before the switch.
- Scratch left on disk: `%TEMP%\risu-phone-8\apk-src` (a scratch git worktree, removed at close), the heavy-run slot A described in deviation 10.
- Incidents with no data change: a mistaken tap on Reset (confirm answered NO), a stray tap that opened Settings > Personas (nothing edited), and a blind tap that added a stray empty effect to a fixture row.
