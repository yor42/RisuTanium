# #1979 / #1980 / #1961: the chat shell's warm open A/B (focus and mount scan) and the classic list's mounted rows (2026-12-13)

Measurement only; no application code changed. Follows `Agents/Findings-2026-12-12-1789-1790-warm-open-remeasure.md` Part 2 (MC-11361) and `Agents/Findings-2026-12-12-1463-library-scale-bottlenecks.md` item 6. Perf bars are soft (MC-7895); the rule from #1790 applies: a change is kept only if the open gets shorter, not if the work only moves. OBSERVATION and INFERENCE are marked. Rulings: MC-11490 and MC-11491 (`Agents/mc/chatopen.md`).

## Part 1: #1979 and #1980 on the Note 9 (chat shell on)

### Setup
- **Build:** MEASURE release APK of origin/main `a0e32c832` (after the #1984 `checkImg` memo), built under `android-build` lease `rchatopen-build` from a detached worktree (status: only the generated Android manifest and `gradlew` differ, CR only; `git diff --ignore-cr-at-eol` empty). Unsigned SHA-256 `7247F8CDD7AF3F86C13457C2E38BB86DEB5C119D9BD30E22D6849F66117856AA`, test-signed SHA-256 `E7BC885B70A02244B0136B667364BEBA16E5CEAD91DFCDE2AC33AF2D16C92B4D`.
- **Device:** Note 9 phone 2 (SM-N960N, serial `2ac8...7ece`), lease `rchatopen-n9`; reset helper `start` installed the APK with `install -r`; `end` released clean (end census equal to the baseline). Wi-Fi off throughout; CPU 31.5-37.1 C before every launch (none above the 42 C wait threshold).
- **Fixture and driver:** the #1773/#1789 fixture (`risu1715.bin`, SHA-256 `71283434...A076`; HEAVY1462 with 400 messages), imported after `pm clear`; chat shell on through `risuChatShell.enabled` = `1`. Driver `open3.mjs` = the #1789 Part 2 driver (`open2.mjs`) plus focus variants and a shell check repeated after the cold open (the first rep, c1, started on Home, read the shell as off and stopped; it is not used). One fresh launch per rep: one cold open and three warm opens (ALLOC1715, then HEAVY1462 from the character drawer), or one warm open when profiled (CDP `Profiler`, 1 ms).
- **Variants (diagnostic experiment, CDP-injected per launch, page code unchanged).** Scan part as in #1790: `noscan` (`getAnimations({ subtree: true })` returns `[]`, skipping the `cardAnimationHold` scan), `timed` (the calls pass through, timed). Focus part, active only from the tap until the open is quiet: `ftimed` (each `HTMLElement.prototype.focus` call timed), `fprevent` (adds `preventScroll: true`), `fdefer` (the call is queued to a `setTimeout` after the next animation frame and runs only if focus is still on `body` or nothing). Order interleaved: base, fdefer, noscan, fprevent, three rounds; then one launch each of timed and noscan+fdefer (three warm opens each), and base, fdefer, noscan profiled. Raw data (scratch, not committed): `%TEMP%\risu-b715\chatopen\run\` (`open-out.jsonl`, `result-d1.md`, `result-d1b.md`, `result-d2.md`, `*.cpuprofile`), analysis `%TEMP%\risu-b715\chatopen\an3.mjs`, `stk.mjs`, `top.mjs`.

### Which focus call (#1979; OBSERVATION from profiles and source)
In the #1789 Part 2 profiles and in this run's base profile, the `focus()` self time (466, 306 and 471 ms) has one caller: an effect teardown during the Svelte flush of the tap. Mapped through a local production build of the same source, it is the overlay teardown in `src/lib/SideBars/Sidebar.svelte`: when the character drawer (a modal overlay in the shell) closes, it removes `inert` from the page and returns focus to the element a keyboard switch named (`resolveSwitchFocus`: the transcript, the switch frame or the retry control) or, for a pointer tap, to the opener (here the shell's Back button). It is not the transcript or the composer.

### Results (unprofiled warm opens; median, range; ms from the tap)

| variant | n | text | painted | all rows filled | open frame (LoAF) | longest long task | long-task sum | RecalcStyle | focus ms | scan ms (calls) |
|---|---|---|---|---|---|---|---|---|---|---|
| base | 9 | 1,438 (1,327-1,582) | 1,467 (1,363-1,662) | 1,380 | 1,241 | 1,216 (1,102-1,366) | 2,052 (1,740-2,277) | 643 | n/a | n/a |
| fdefer | 9 | 1,532 (1,354-1,673) | 1,539 (1,376-1,688) | 1,491 | 1,336 | 1,327 (1,124-1,469) | 1,994 (1,908-2,374) | 626 | 322, after the open | n/a |
| fprevent | 9 | 1,507 (1,298-1,574) | 1,537 (1,370-1,598) | 1,448 | 1,304 | 1,292 (1,091-1,363) | 2,169 (1,988-2,354) | 662 | 436 | n/a |
| noscan | 9 | 1,483 (1,355-1,615) | 1,498 (1,378-1,717) | 1,441 | 1,287 | 1,279 (1,138-1,402) | 1,908 (1,647-2,317) | 384 | n/a | 0 (29 skipped) |
| timed | 3 | 1,493 | 1,502 | 1,450 | 1,307 | 1,299 | 2,243 | 651 | n/a | 281 (29) |
| noscan+fdefer | 3 | 1,509 | 1,530 | 1,469 | 1,304 | 1,296 | 1,958 | 354 | 347, after the open | 0 (29 skipped) |

Cold opens (n = 1-4 per variant) moved within noise as well (text 2,137-2,781 ms; longest task 1,616-2,261 ms).

**Profiles (one warm open each; shares, profiler overhead inflates time).** Base: `focus` 471 ms self (from the `Sidebar.svelte` teardown in the flush), `getAnimations` 296 ms (the `cardAnimationHold` scan from the `nearViewport` callback), GC 186 ms. `fdefer`: `focus` 362 ms self, now in its own task after the open (its stack starts at the deferred callback), `getAnimations` 287 ms; the open's longest task is not shorter. `noscan`: no `getAnimations`; `focus` 535 ms.

### Verdicts
1. **#1979: moving the focus does not make the open shorter (OBSERVATION).** With the focus deferred past the first frame, text and paint are not earlier (1,532 against 1,438 ms) and the open frame and longest task are not shorter; the focus still costs about 320-360 ms, now as a second long task after the open. `preventScroll` changes nothing (436 ms in the call). By INFERENCE, the style and layout the call forces are needed by that frame's rendering anyway, or the call's cost is not layout of the new rows (removing `inert` from the page invalidates its style); either way the work does not leave the open. Focus order and the keyboard return path stay as they are. No change; #1979 closes with these findings (MC-11490).
2. **#1980: skipping the mount scan with the shell on moves the work but does not shorten the open (OBSERVATION).** The scan is real with the shell on (29 calls, 281 ms timed, against 21 ms on the classic screen in #1790), and skipping it cuts RecalcStyle from 643 to 384 ms and the long-task sum from 2,052 to 1,908 ms, but text and paint are not earlier (1,483 against 1,438 ms) and the longest task is not shorter (1,279 against 1,216 ms). By the #1790 rule, no change; #1980 closes with these findings (MC-11490). The combination with the deferred focus is no better.
3. **What dominates the shell's warm open** is unchanged from #1789 Part 2: one task of about 1.2-1.3 s whose largest parts are native work (`(program)`), the focus, the scan and GC; neither lever above shortens it.

### Limits (Part 1)
One phone, one synthetic fixture, one build; n = 9 warm opens per main variant, 3 (one launch) for `timed` and the combination, one profiled open each. Rounds were interleaved but the variants of one round ran minutes apart (thermal readings in the run folder). `text`, `painted` and `all rows filled` are DOM callback times, not pixel checks. The variants are page-level wrappers, not the app change itself: `fdefer` defers every `focus()` call between the tap and the quiet point (one call per open was observed). The device-runner of dispatch d1b ran reps c6-c8 in the foreground after its background loop died after c5 (no rep ran twice).

## Part 2: #1961 on the PC (classic chat screen)

**Setup.** i9-13900KF, Chrome 158, production `vite build` of origin/main `a0e32c832` served by the worktree's Node server, the #1463 pass-2 wide fixture (copy), 1x and CDP 4x throttle (a rough phone stand-in); chat shell off. The #1463 `pcN` harness with new scripts for the DOM counters and the detached-node check. Raw report (scratch): `%TEMP%\risu-b715\chatopen\1961\result.md`, raw JSON in `1961\out\`. Best-case hardware.

**Where the row cap comes from (source).** `src/lib/ChatScreens/legacyWindow.ts` (`LEGACY_MOUNT_CAP` = 100, `legacyTrimPages`) and the scroller's `onscroll` in `DefaultChatScreen.svelte`: scrolling near the top adds 15 rows per event without a bound; the window is trimmed back to the cap only by a scroll event with the reader at the bottom. Rows from the fourth newest on carry `content-visibility: auto` (`src/ts/gui/legacyRowVisibility.css`), which skips their layout and paint but leaves them in the DOM.

**Measured (OBSERVATION, n = 3 per throttle).**
- 510-message chat: open 30 rows, 6,730 attached nodes; scrolled to the top 511 rows, 81,891 nodes; back at the bottom 100 rows, 17,674 nodes, from the first scroll event there. After a GC the DOM counter and heap fall to the capped state; the "83k" in #1463 was the peak with the reader at the top, not retained memory.
- Scrolling down through all 511 mounted rows: 59.7 fps at 1x and 57-60 fps at 4x, 1-3 gaps over 50 ms. The #1463 figure of 41-45 fps at 4x did not reproduce unprofiled; its cause is not established.
- 10 chat switches inside one character: attached nodes constant (24,835) and the DOM counter returns to the same value after GC in all 6 runs; the "6.5k nodes per switch" in #1463 was garbage between GCs, not a leak.
- `SideChatList` mounts every chat: 207 rows, 828 icon controls, +18,294 nodes; click to painted 91 ms at 1x, 582 ms at 4x (50 chats: 57 and 126 ms; 20 chats: 60 and 246 ms).

**Verdict.** On the PC the numbers do not justify a Tier 2 windowing and anchoring change: the peak is bounded by the chat's length (a 5,000-message chat scrolled to the top would mount about 5,000 rows, extrapolated, not measured) and is released at the bottom, and scrolling holds its frame rate. No phone figure exists yet; #1961 stays open for a Note 9 scroll and sidebar-open row before a decision (MC-11491).
