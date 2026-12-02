# Findings: phone rows R3 to R6 of #707 (stage c) and the owed stage a/b items, NORMAL build

Date 2026-12-02. Session: phone-707c (phone device session 6, Sonnet orchestrator; one `sonnet-coder` device runner per dispatch, one at a time, observations only). Refs #707. No closing keyword (#707 is closed by PR #1218).
Raw files stay in `%TEMP%\risu-phone-707c\` (not committed): per-dispatch results `d1-result.md` to `d4-result.md`, the runners' scripts and run JSON, the guard log `run\adb-commands.log`, the briefs `brief-d1..d4.txt`, and 112 screenshots in `shots\` (prefixes `d1-` to `d4-`, cited below by name). Runners recorded observations; every line marked JUDGEMENT is this session's, judged against each row's own acceptance (`Agents/stages/707/STAGE_C_HANDOFF.md` "Device rows owed"; spec `docs/design/studio/PRESET_TEMPLATE_SPEC.md` sections 4.2, 4.4, 4.5, 4.9, 12). Lane A decides acceptance.

## Build, device, lease

| Item | Value |
|---|---|
| Source | origin/main `11131b5a20a74e3499fbc5566619f4e9d22b5b86` (merge of PR #1218, #707 stage c) |
| Build | `build-apk.ps1 -Kind release` in a scratch worktree (detached HEAD, `node_modules` junction, gitignored generated Android files copied in); `build-result.json`: `commit.head` as above, `dirty: false`, verdict pass (`signesult.json` records the host checkout where `sign-install.ps1` ran, `6462bc12e`, dirty, so it is not the source identity: the signed APK derives from the unsigned artifact above and the guard read-back matches it). After the build and signing `git diff --ignore-cr-at-eol --stat` listed no file (only the line-ending warnings for tauri's rewritten `AndroidManifest.xml` and `gradlew`); checked by this session at the end of the run, not recorded in a result file |
| sha256 unsigned | `1ED9B1FEA13A76153CCF1EE23C50D9755B1E4C5AC9A8ADCB6DE00F2C85ECFD9B` |
| sha256 signed (test key `69c387cd...9aaf`, `sign-install.ps1`; not the release key) | `06056E78C3C1938B84987C564B5944A5A0D49C14A1E785798051D0D5AAEA16B6` |
| Install | `sign-install.ps1` (verdict pass, installed), then helper `start --apk <signed> --apk-sha256 <hash>`: guard log `apk-readback ... base_apk_sha256=06056e78...16b6 match=yes` |
| Device | phone 2, SM-N960N, serial `2ac80128013f7ece`, Android 10, viewport 411x773 CSS px, DPR 2.625, WebView Chrome/156.0.8078.47; leases `p707c-build` (android-build, released after the hash was recorded) then `p707c-phone` (note9, ports 6310-6329, CDP 6311); a heavy-job slot during the build (free RAM 14.7 GB at the check) |
| Reset | none owed by the grant; no `pm clear`. The profile kept the earlier preset `R12-P1` (112 items) from session 5 |
| Network | `net-status` `wifi_enabled=off associated=no validated=no` at the start (before signing), at each dispatch start and end, and after the last dispatch; `reverse --list` empty throughout; the only forward was `tcp:6311`, removed by the last dispatch (`forward --list` empty) |

## Deviations (named)

1. The runners were registered as `sonnet-coder` on Sonnet (the policy's device route; session 5 recorded that `device-runner` on Sonnet is refused).
2. d1 started a network observer with `Start-Process` and an argument array, which the brief forbids; the observer only read (`Network.enable`) and exited on a stop file. Later dispatches' briefs repeated the ban; no recurrence.
3. d1 created C707-P1 as the second row named "New Preset" in the tree (a "New Preset" already existed) and renamed it; the Manage presets row opens read-only, the editable form is reached from the tree's preset > Advanced row.
4. R4.2 keys are CDP `Input.dispatchKeyEvent` (trusted synthetic key events, not a physical keyboard); header focus was set with DOM `focus()`.
5. R3.2: Studio has no side panel in the DOM (see R3.2), so the "does not open" clause could not discriminate; recorded as such.
6. R3.3 first attempt superseded (layout shifted when the keyboard closed; target re-read); repeated twice (Prompt and Name fields).
7. R6 ran on the 112-item `R12-P1` (at least 100), mostly empty plain items; the drag was 8 cards away (collapsed), not 10.
8. GBoard Korean stays NOT RUN (not an enabled IME; the guard does not allow enabling IMEs); every Hangul input here is the Samsung keyboard (HoneyBoard, Cheonjiin) and is labelled.
9. The R1 step 1 (a template-less preset) stays NOT RUN: Studio's "New preset" and the pre-existing preset both start with the 13-item template; no UI route to a template-less preset appeared (as in session 5).

## R5 (warnings box, totals, chip, online-only): PASS

Preset C707-P1 (13 default items: Plain, Character description, Persona, Plain, Lorebook, Plain, Author's note, Supa/HypaMemory, Plain, Chat, Chat, End-injected, Plain), model "Anthropic Claude 4.6 Sonnet".

- R5.1: warnings region present (`role="status"`, `aria-live="polite"`), empty, box absent; fixed "885 Approximate Tokens", exact "885 Exact Tokens", chip "Counted with Claude 4.6 Sonnet" (`d1-15-r51`).
- R5.2: appending " C707 alpha beta" to the first Plain prompt: totals 885 -> 889/889 after the debounce (read at 1.6 s and 3.1 s, same); one History undo: 885/885 (`d1-16`, `d1-18`).
- R5.3: removing the first Chat: box "Chat ranges not connected: [-2]", totals 885/885; removing the second Chat: "No chat item ends at Until Chat End" and "Chat ranges not connected: [-2]"; removing Lorebook: "No lorebook item"; removing Character description: "No description item", totals 879/879. Each undo restored 13 items, no box, 885/885 (`d1-19` to `d1-24`).
- R5.5 online-only: through the UI, Experimental on, main model "Google Cloud Gemini Flash Latest", Google Cloud Tokenization on (start values: model Claude 4.6 Sonnet, Experimental off, Google Cloud Tokenization off; all three restored and read back). Chip "Gemini Flash Latest only has an online tokenizer"; totals "≈ 1063 / ≈ 1054", after the edit "≈ 1067 / ≈ 1058" (`d1-34-r55-online-chip`). A read-only `Network.enable` observer covered the whole window (about 31 s): only `http://ipc.localhost` (POST/OPTIONS, 200) and `http://tauri.localhost` (GET, 200), no `loadingFailed`, no other host; `net-status` after: Wi-Fi off. Back on the local model the same edit gave 893/893, no mark, chip "Counted with Claude 4.6 Sonnet", and the same two internal hosts only (15 POST, 5 OPTIONS, 6 GET).
- JUDGEMENT: PASS. The box and totals follow each edit, the chip names the active model, and with an online-only model the chip shows the estimate wording with the approximation mark and the only requests seen are the app's own ipc/tauri scheme calls (Wi-Fi was off throughout; the observer sees every request the page makes). The observer saw page requests only, not native-side traffic; that part rests on Wi-Fi off.

## Check (a): `{{slot}}` warning: DEFECT STILL PRESENT in stage c

On C707-P1, the Author's note card with "Custom inner format" on (the textarea starts with the default `{{slot}}`) shows "1 problem", "Warning Line 1 'slot' only works in a prompt item's inner format" (`d1-39-authornote-inner`). Identical on Persona, Character description and Supa/HypaMemory with their default `{{slot}}` inner format (`d1-40` to `d1-42`), and on a Plain prompt whose Prompt text is `{{slot}}` (`d1-43`). The section warnings box stays empty in all cases (it carries the template-check codes only).
Source: `src/lib/Studio/LongTextField.svelte` calls `checkCbs(text, index, { mode, slotAllowed: false, typingAt })` for every field, and no caller passes `slotAllowed` true (grep over `src` finds only that line), while `StudioPromptItemCard.svelte` writes `{{slot}}` itself when the switch is turned on and the spec (revision notes, "Small facts" item 12) records that classic's custom inner format switch writes `{{slot}}` when turned on.
JUDGEMENT: a defect. The warning text is the message for a slot used outside an inner format, yet it appears on the inner format field whose default value is `{{slot}}`. It is not in the section's warnings box (so spec 4.5 is unaffected); it is the per-field CBS check. Not fixed here; a follow-up should make the inner-format field `slotAllowed: true`.

## Check (b): typed range values: stored as numbers

Chat item, Advanced on, Until Chat End off. Range Start (type `number`, step 1) typed `3`, Range End typed `7`:
- DOM value while focused after typing: "3" / "7" (the field was selected before typing, so no leading "0" remained).
- Right after the blur commit: "3" / "7". After collapsing and reopening the card (body remounted from the stored value): "3" / "7". No "foreign" note line. One new History id per commit (85, 86).
- Source: `onInteger` stores `Number(input.value)` and re-renders `String(stored)`; `numberText` renders only a finite number, so a stored string `'03'` would render empty with the foreign note. JUDGEMENT: the stored type is **number** (3 and 7), not the string `'03'`. Session 5's `03`/`07` reading was the raw typed text in a field that still held `0` (typing appended to the existing value); the stage-c commit normalises it.
- The section box then read "Chat ranges not connected: [3, 7]" (expected for that range).

## R4 (buttons, Alt+Arrow, focus, announcement): PASS

Notes: key events are CDP trusted synthetic events (deviation 4); list 14 to 15 items.
- Buttons: a Move down/up on a mid card moved it one place, announcement "Moved to position 7 of 14" then "6 of 14"; focus stayed on the button used (the moved card's own button). Moving a card to first: its Move up disabled, focus landed on its Move down; to last: Move down disabled, focus on its Move up; 18 moves gave 18 History steps.
- Keys: Alt+ArrowDown on a card's header open button: card moved, focus stayed on that header's open button, announcement "Moved to position 8 of 14"; Alt+ArrowUp back: "7 of 14". Alt+ArrowUp on the first and Alt+ArrowDown on the last card: no move, no step, announcement text unchanged (stale previous text). Plain ArrowDown and Delete: nothing happened (Delete not bound, as specified). Button move and key move gave identical lists.
- Remove: middle card removed, focus on the next card's header open button, "13 items"; last card removed, focus on the new last card's header, "12 items". Undo twice: focus on the section container (`studio-preset-presetPromptTemplate`) both times (spec: the section). Add via the picker: new card opened, focus on the picker, "15 items".
- Expand all / Collapse all and Ctrl+Alt+O (CDP, fires with focus in a Name field, toggles all cards, no "o" typed, no History step).
- Targets: handle, Move up, Move down, Remove are 44.00 x 44.00 CSS px; the open button 139.43 x 44.00.
- Observations: (1) after two undos of a remove, the open marker moved from the Chat card to the Plain card at the same position (the open set is positional; the handoff lists this as a known limit, spec 4.6 says open state is not restored by history). (2) the "Expand all" label wraps to two lines at 411 px (`d2-06`); cosmetic. (3) A no-op key at an end leaves the previous announcement text in the live region.
- JUDGEMENT: PASS against "same list by buttons and keys, focus as spec 4.9, announcement 'Moved to position n of total'". TalkBack not asked, not run.

## R3 (touch drag): PASS for the checked clauses; autoscroll feel owed; one clause not discriminating

CDP `Input.dispatchTouchEvent` (pointerType touch), 20 to 30 moves, elementFromPoint verified the handle each time. Scroller `MAIN.overflow-y-auto`.
- R3.1: persona card dragged 3 places: `data-dragging` set (opacity-60, `d3-02`), drop line shown, order correct, exactly one new History id. Drop on its own slot: no drop line, no step.
- R3.2: Studio has no side panel in the DOM (App.svelte: Studio replaces the sidebar; the panel gesture's opening zone is a 32 px left strip and the handle sits at x=60). Control swipes (120 px sideways from a label, and from the edge zone) opened nothing either, so the detector could not be shown to work in this screen. A handle drag with 100 px sideways drift and 40 px down: no panel element, order unchanged, no step. JUDGEMENT: "no panel opens" holds trivially; the clause is not discriminating on this screen and stays owed only if the panel can exist on Studio (it cannot in this build).
- R3.3 (keyboard up): Samsung keyboard shown (visualViewport 445), `C707held` typed in card 0's Prompt, then a touch drag on another card's handle: `activeElement` BODY 60 ms after touchStart, keyboard gone by 500 ms (viewport 774), the drag continued and moved the card once; History +2 rows (the typed text and the move; the order of the two is inferred, not observed, so "one step for the drag" is read from the move alone); `C707held` only in card 0, no stray in any of 21 cards. Repeated with the Name field: same. The card layout shifted by about 329 px when the keyboard closed, so the target was re-read after the close (first attempt superseded).
- R3.4 autoscroll: band 56 px, scrolled at about 710 px/s toward the top (scrollTop 3819 -> 2774 in 1.5 s) and about 712 px/s toward the bottom (4223 -> 5279); each ended with one step and the card at the first/last position. **Autoscroll feel: maintainer feel owed.**
- R3.5: drop onto a collapsed card and onto the upper and lower halves of an open card: the card landed before/after as the drop line showed, one step each, the open set followed the cards. The upper half of a 894 px open card was not reachable (not run).
- R3.6: a 150 px vertical touch swipe starting on a card's title label scrolled the page (3982.5 -> 4124.6), no drag, no step. The same swipe starting on the handle drags the card (two slots, one step), as designed.
- R3.7: Escape during a held drag cleared `data-dragging` and the drop line, no step.
- JUDGEMENT: PASS for R3.1, R3.3, R3.4 (numbers recorded), R3.5, R3.6, R3.7; R3.2 not discriminating (no panel exists). Autoscroll feel and a real-finger repeat are the maintainer's.

## R6 (112-item template): FAIL on the Expand all clause, rest PASS

Hardware: Note 9, Exynos 9810, Android 10, WebView Chrome/156. Template R12-P1, 112 items (93 plain, mostly empty), all collapsed at open.
- Form open: tap to first poll with 112 cards 581, 592, 596 ms (adb exit 562, 569, 548 ms; the mount appeared in one poll). Session 5's previous build: 598/583/575 ms with 100 items. No change.
- Scroll (collapsed, 18 adb swipes): p50 frame gap 16.7 ms, max 50.2 ms, 4 gaps over 50 ms, none over 100 ms. The last swipes could not scroll the form's tail below the list (swipe started on a textarea of a later section; not a list result).
- **Expand all** (112 cards): all card bodies mounted about 2.0 s after the tap; the rAF sampler recorded one gap of **1487.2 ms** (two gaps over 100 ms), and the polling evaluate was blocked about 1.5 s; form height 15,497 -> 70,966 CSS px; PSS 224,208 -> 225,324 KB. Scrolling the opened list (33 swipes, 66,693 px): max gap 33.5 ms. Collapse all: one gap of 237 ms.
- Drag (CDP touch, 8 cards away collapsed): new order 113 ms after touchEnd, max gap in the window 133.6 ms, one History step per drag; an expanded drag (2 cards, with an autoscroll leg) 181 ms.
- Typing into card 40's Prompt with the Samsung keyboard: one `input text` of a 31-character sentence arrived complete and in order (adb exit 1940 ms; the page saw 4 intermediate states); ten single characters: change seen -16 to +20 ms against the adb exit, 10 of 10 present; 18 Hangul key taps gave 18 distinct composition states and the value "아가나다사바" (6 syllables, no skipped state); a CDP `imeSetComposition` then `insertText` supplement (synthetic, labelled) appended "한글" twice (the insert does not replace the composition, as CDP `insertText` behaves). Committed by a tap outside; text only on card 40; the History panel listed 7 entries at the end of R6.4 and R6.5 (3 drags and 4 text steps), so the per-commit step count was not read separately. The rAF gap over the whole typing window (52.6 s, includes keyboard show/hide and polling) reached 969 ms once (15 gaps over 100 ms), not attributed to a step.
- Thermal/memory: battery 31.8 C at start, 32.0 C at end (USB, 100%); PSS 253,204 KB (C707-P1 form), 224,208 collapsed, 225,324 expanded, 227,576 after typing, 235,673 at the end.
- JUDGEMENT: scroll, drag, form-open and keystrokes have no visible stall and no dropped keystroke. Expand all on 112 items freezes the page for about 1.5 s on the Note 9 (the stage c handoff's R6 asks for "no visible stall"). That is a defect for the Expand-all clause at this size; its cost is mounting 112 card bodies at once (547 inputs). The 969 ms typing-window gap is unattributed and not judged. Items were mostly empty; 100 long texts were not measured.

## Chain-of-thought item (R2 row 1): PASS

"Show Unrecommended Settings" start OFF; turned ON through the app's Settings > Advanced Settings (during: ON); the preset's "Custom chain of thought" switch appeared (start false), turned on (one History step); the Add picker then offered "Chain of Thoughts" (12 options). Adding it: +1 item, +1 History id; card fields: Type, Name, Special Type (No Special Type, Main Prompt, Global Note), Prompt (with find and expand icons), Role (System Prompt default). Undo removed it. Restored: custom switch off, "Show Unrecommended Settings" read back OFF; the switch and the picker option disappear again. JUDGEMENT: PASS against "each add is one step and the card shows that type's fields".

## Verdicts summary

| Row | Verdict |
|---|---|
| R3 touch drag | PASS (R3.1, 3.3 to 3.7); R3.2 not discriminating (no side panel on Studio); autoscroll feel: maintainer feel owed; upper half of an 894 px open card not run |
| R4 buttons and keys | PASS (open-marker shift after undo and wrapped "Expand all" label noted) |
| R5 warnings, totals, chip | PASS (online-only: estimate chip, no external request) |
| R6 scale | FAIL on Expand all (about 1.5 s stall at 112 items); form open, scroll, drag, typing PASS |
| (a) slot warning | defect remains: false per-field warning on every default inner format |
| (b) range values | stored as numbers (3, 7) |
| cot row | PASS |
| R1 step 1 (template-less preset) | NOT RUN (no UI route) |
| GBoard Korean | NOT RUN (Samsung keyboard used and labelled) |

## Defects found (evidence above, not fixed here)

1. **`{{slot}}` warning on inner-format fields** (`LongTextField.svelte`: `slotAllowed: false` for every field), seen on Author's note, Persona, Character description and Supa/HypaMemory cards at their default `{{slot}}`.
2. **Expand all on a 112-item template stalls the page about 1.5 s** on the Note 9 (rAF gap 1487 ms, `d4-10-r63-expanded`); a lazy or batched body mount would avoid it.
3. Minor: "Expand all" label wraps to two lines at 411 px; after undo of a remove the open marker follows the position, not the card (known limit).

## State left

Installed: the NORMAL release build above (signed sha256 `06056E78...16B6`, test key), app foreground on Studio > `R12-P1` (112 items, card 40 and card "N3아Z4아" edited by the runs), presets `C707-P1` (21 items) and `New Preset` and `R12-P1`, Studio preview on, settings restored (Experimental off, Google Cloud Tokenization off, Show Unrecommended off, main model Claude 4.6 Sonnet). Forward `tcp:6311` removed, `reverse --list` empty, `net-status` Wi-Fi off. No files pushed to the phone. Helper `end` (same run folder `%TEMP%\risu-phone-707c\run` as `start`) answered `status ok, needsReset false, released`; the build lease was released after the build; the heavy-job slot was removed; the scratch build worktree was removed (junction first, non-recursive).

## Open for lane A (not judged here)

- Autoscroll feel and a real-finger repeat of R3 (maintainer).
- R1 step 1 and the "returns to the switch row" half of R1 step 2: still need a template-less preset.
- GBoard Korean for R1 step 3 and R2 row 4.
- Whether to ticket defects 1 and 2.
