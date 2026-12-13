# #1961 on the Note 9: the classic chat list's mounted rows and `SideChatList` (2026-12-13)

Measurement only; no application code changed. Refs #1961 (not Closes). Follows `Agents/Findings-2026-12-12-1463-library-scale-bottlenecks.md` item 6 and `Agents/Findings-2026-12-13-1979-1980-1961-chat-open-and-classic-list.md` Part 2 (PC), and the maintainer ruling MC-11491 (a Note 9 row, then a decision between closing and a Tier 2 windowing design). Perf bars are soft (MC-7895). OBSERVATION and INFERENCE are marked.

## Setup

- **Hardware:** Galaxy Note 9 phone 2 (SM-N960N, serial `2ac80128013f7ece`), Chrome/156 WebView, 411 x 773 CSS px at DPR 2.625, Wi-Fi off (`net-status` read back at start, before every launch and at the end), CPU 30.5-38.2 C at every launch (no wait needed). The Note 9 is the realistic floor, not best case.
- **Build:** the MEASURE release APK of origin/main `a0e32c832`, test-signed (SHA-256 `E7BC885B70A02244B0136B667364BEBA16E5CEAD91DFCDE2AC33AF2D16C92B4D`), reused from the chat-open session (`%TEMP%\risu-b715\chatopen\main-signed.apk`). No rebuild: `git diff a0e32c832 origin/main` over `src/lib/ChatScreens`, `src/lib/SideBars`, `src/ts/gui`, `src/lib/UI` and `src/styles.css` is empty at origin/main `11dc8479e`. The phone held an APK with another signer, so the lease holder ran `uninstall` and `install -r` of this build on phone 2 (MC-3874; synthetic data only).
- **Leases:** `rclassic1961-n9` (phone 2). The `workflow-device-reset.mjs end` helper cleared the app data and released it clean by census class (no start baseline, because the install was by hand after the helper's install failed with a signer mismatch). A later request (`rclassic1961-n9b`) was granted phone 1; it was released unused (phone 1 is another session's), which is why the 30-row control (below) was not run.
- **Fixture (synthetic, c806 generator `buildCharacter` with a per-character `heavy` override, `raw/mkfix.mjs`):** `classic1961.bin`, 7,026,736 bytes, SHA-256 `8c8a623e8503835222eaf7e27ed605ef46fad30999bb9dbdcb67113399f41da6`, imported by the CDP file-chooser path. Characters: SC500 (2 chats x 500 messages), SC300 (2 x 300), SC200 (200 chats x 6 messages). Chat shell off (classic screen; the fixture has no `risuChatShell` key).
- **Driver:** `raw/m.mjs` (CDP page evaluate, `Input.dispatchTouchEvent` taps and `Input.synthesizeScrollGesture` touch flings, no adb input). One fresh launch per rep (`relaunch.ps1`), launches run one after another, each started by a `device-runner`. The page's own `requestAnimationFrame` deltas are logged while a measured pass runs, `PerformanceObserver` long tasks are logged beside them. Seeking to the top is a programmatic `scrollTop` jump and is not measured; the measured pass is a downward fling pass of 2,400 px at 6,000 px/s per gesture from the top of the list to the bottom. Node counts: `attached` = a `TreeWalker` count of every node in the document (all node types); `counter` = `Memory.getDOMCounters().nodes` (includes nodes not yet collected); `after GC` = after two `HeapProfiler.collectGarbage`.
- **Raw data (committed):** `Agents/stages/1961/raw/m-out.jsonl` (one JSON row per observation), `raw/analysis.txt` (output of `raw/an.mjs`). Per-launch logs, thermal and net-status readings, `adb-commands.log` and screenshots: `%TEMP%\risu-b715\classic1961\run\` (scratch, not committed). The rep ids `p-scroll`, `p-side` and `p-switch` (the pilot launches of the final driver) are data and are in `raw/m-out.jsonl`. Superseded runs (a seek that hit its step cap, a launch killed by the runner's shell time limit, an open-scenario bug and an off-screen card bug, all driver faults) are in `m-out-pilot1-superseded.jsonl` and `m-out-pilot2-superseded.jsonl` there and are not used.

## Where the classic row cap comes from (source trace)

- `src/ts/chatLoadPages.ts:1-2`: the initial window is 30 rows (`DEFAULT_CHAT_LOAD_INITIAL_PAGES`), each growth step adds 15 (`DEFAULT_CHAT_LOAD_ADDITIONAL_PAGES`).
- `src/lib/ChatScreens/DefaultChatScreen.svelte:109`: `loadPages = $state(getInitialChatLoadPages(DBState.db))`.
- `src/lib/ChatScreens/Chats.svelte:166-167` and the loop at `:191` (`for(let i=loadStart ; i >= loadEnd; i--)`): the list renders message indexes `messages.length - 1` down to `messages.length - loadPages`. The only other bound is the fold branch (`:178-180`), which starts the loop at the folded message index instead; nothing else limits the mounted rows.
- Growth: `DefaultChatScreen.svelte:694-695`: the scroller's `onscroll` adds `getAdditionalChatLoadPages` (15) whenever the reader is within 100 px of the loaded top and the chat has more messages. Nothing bounds this, and a long fling fires many scroll events.
- The only cap: `src/lib/ChatScreens/legacyWindow.ts:8` (`LEGACY_MOUNT_CAP = 100`) and `:29-37` (`legacyTrimPages`), applied at `DefaultChatScreen.svelte:709-720`, which shrinks `loadPages` to the cap only from a scroll event with the reader at the bottom (`isAtBottom`, `:703`) that did not itself grow the window and with no editor draft open, no fold active and no jump-to-message in flight.
- Rows from the fourth newest on carry `content-visibility: auto` (`src/ts/gui/legacyRowVisibility.css:8-11`), which skips layout and paint but leaves the rows in the DOM.
- `SideChatList`: `src/lib/SideBars/SideChatList.svelte:393` is `{#each chara.chats as chat, i}` with no window. `src/lib/SideBars/Sidebar.svelte:605` mounts it in the default branch of sidebar mode 0 (not in shell mode, with a character selected and settings closed, not for the playground character, and not while the quick-settings, dev-tool or bot-maker panels are showing); the closed sidebar does not unmount it, which the 200 buttons present before every sidebar open show.

## Results (Note 9 phone 2, classic screen)

### Scroll top to bottom (OBSERVATION; n = 3 launches per chat, one measured pass each)

| chat | mounted rows open / top / bottom | attached nodes open / top / bottom | counter nodes top / bottom / bottom after GC | heap MB open / top / bottom after GC |
|---|---|---|---|---|
| SC500 (500 messages) | 30 / 501 / 100 | 5,406 / 67,106 / 14,576 | 72.5-75.8k / 70.2k / 17.5k | 55.5-59.7 / 98.3-104.7 / 66.4-66.7 |
| SC300 (300 messages) | 30 / 301 / 100 | 5,406 / 40,906 / 14,576 | 46.3-48.3k / 19.9-43.6k / 17.5k | 52.7-59.4 / 78.8-84.0 / 59.5-66.0 |

The row count includes the greeting row (index -1). Every rep was identical in rows and attached nodes (the mounted set is deterministic); the counter varied only with when the collector ran. The measured pass walks all 501 (or 301) mounted rows; the window trims to 100 rows only when the reader reaches the bottom.

Frame stats of the downward pass (every `requestAnimationFrame` delta from the first gesture to the bottom; the idle frames between gestures are included, so the rate is, if anything, flattered):

| chat | reps | frames/s (each rep) | median | frames over 33 ms / 50 ms / 100 ms (median of 3) | time in gaps over 50 ms (median of 3) | worst frame |
|---|---|---|---|---|---|---|
| SC500 | 3 | 39.1, 38.7, 39.0 | 39.0 | 3,029 / 1,058 / 363 | 89.5 s of a 332-342 s pass | 1.59-1.62 s |
| SC300 | 3 | 39.1, 38.6, 40.4 | 39.1 | 1,883 / 659 / 197 | 54.3 s of a 208-209 s pass | 0.92-1.12 s |

Frame time p50 16.7 ms in all six reps (so most frames hit 60 Hz), p95 50.2-66.7 ms, p99 117-134 ms. Long tasks over the pass: SC500 101-109 tasks, 8.95-9.43 s in total, longest 270-318 ms; SC300 59-95 tasks, 4.9-8.2 s, longest 213-313 ms. Pass length scales with chat height (SC500 1.33 M px, SC300 0.84 M px; a row is about 2,650 px high on this phone at 411 px width), not with a stall that grows with mounted rows.

**INFERENCE (limited).** The frame rate is the same (about 39 fps, same stall share: 25-27 % of the pass in gaps over 50 ms) with 301 and with 501 mounted rows, so within that range the mounted-row count does not set the stall rate; the cost comes from rendering the rows that scroll into view (the first paint of each row that leaves its `content-visibility` skip). No control with only the 30-row window mounted was measured (see Limits), so this does not show what a bounded window would gain.

### Memory and the "leak" question (OBSERVATION)

- Back at the bottom the window is 100 rows and 14,576 attached nodes in every rep; the counter fell from 70.2k to 17.5k and the heap from about 100 MB to 66.5 MB after a collection. In three reps the counter had already fallen before the 3-second reading (SC500 rep 2: 22.6k; SC300 reps 1 and 2: 17.5k); in the others it fell only after the explicit collection. Nothing stays mounted or reachable: no leak.
- Peak at the top: +61.7k attached nodes (SC500) and +35.5k (SC300) over the open state, +43-45 MB heap (SC500) and +25-26 MB (SC300).
- **INFERENCE, not measured:** the peak is linear in mounted rows (about 0.13 k attached nodes and 0.09 MB heap per row on this fixture). A chat of 5,000 messages scrolled to its top would then mount about 5,000 rows, roughly 650 k nodes and about 450 MB of added heap. The fixture's message text is synthetic (median size from the c806 shape); real long messages with images may differ.

### Chat switches (OBSERVATION; 4 switches in the pilot and 10 in a second launch, SC500 Chat 1 <-> Chat 2)

Attached nodes 5,406 at baseline, 5,376 after every switch (30 rows each time); counter (10-switch launch `sw500` only; the 4-switch pilot `p-switch` started from 7,606 and ended at 7,574) 7,898 baseline, 7,870 after every switch, and the same after a collection; heap 59.5 MB at the baseline, 59.5-61.3 MB between switches; after a collection 58.9 MB at the baseline and 60.3 MB at the end (+1.4 MB over 10 switches). The PC's "+6.5k per switch" does not appear on the phone either (no growth at all).

### `SideChatList` (OBSERVATION; SC200 with 200 chats vs SC300 with 2)

- It is mounted with the character: 200 chat buttons are in the DOM before the sidebar is opened (`pre` readings in all three sidebar opens); opening the sidebar added no nodes (20,014 attached nodes before and 19,984 after).
- Opening a character from Home (card tap, three launches each, the app had already mounted the previously used character):

| character | attached nodes after | tap to first painted message row | long-task sum / longest in the window |
|---|---|---|---|
| SC200 (200 chats) | 20,014 | 901, 915, 998 ms (median 915) | 1,172 / 733, 1,158 / 597, 1,301 / 671 ms |
| SC300 (2 chats) | 5,406 | 776, 837, 839 ms (median 837) | 835 / 573, 798 / 633, 825 / 664 ms |

  This is a comparison of two different characters, not a controlled A/B: SC200 opens on a 6-message chat (7 rows mounted) and SC300 on a 300-message chat (30 rows mounted), so SC200 mounts fewer message rows and the node difference, if anything, understates what the 200 chat rows add, while the time difference could also carry the other differences between the two characters. The difference is +14.6 k attached nodes, about +78 ms to first paint (median) and about +350 ms of long-task time; variance across reps is 100 ms on the 200-chat character, so the paint difference is within about one rep spread, while the node and long-task differences are consistent in sign across all three pairs. The 200 rows were present by the time the first message row rendered (`tapToBtns` equals `tapToFirstRow` in every rep).
- Opening the closed sidebar with the list already mounted: 9-15 ms to the buttons, 26-37 ms to painted (3 opens); frame rate during the open 31.8-40.4 fps for about 1.3 s with 2-5 frames over 50 ms (the sidebar's slide-in, not a list build).

## What this does and does not show

1. The classic list's mounted rows behave on the phone as on the PC: bounded by chat length, released at the bottom, no leak, no growth across chat switches. The PC's rate (59.7 fps) is not reached on the Note 9: about 39 fps with 25-27 % of the pass in gaps over 50 ms. The stall rate is the same at 301 and 501 mounted rows.
2. A 200-chat character opens with +14.6 k attached nodes and about 0.08 s later first paint and 0.35 s more long-task time than the 2-chat character SC300 (uncontrolled two-character comparison, n = 3 each; the 200 chat rows are the only mounted-list difference we know of, not the only difference). Nothing is reached later (no sidebar-open delay).
3. The expensive case that remains unmeasured is a very long chat (thousands of messages) where the peak mounted row count would be large.

## Recommendation (not implemented)

- **Do not open a Tier 2 windowing design for the classic message rows now.** On the Note 9 the numbers do not show a cost that mounted rows add (same fps at 301 and 501 rows, no leak, released at the bottom). Windowing the rows would also touch scroll anchoring of a bottom-origin scroller (`DefaultChatScreen.svelte:686`, `legacyWindow.ts`), which is the part that makes it Tier 2 (two interacting mechanisms, user-visible scroll position risk). If a future measurement on a thousands-of-messages chat shows memory pressure, the smallest fix is to bound the growth step at `DefaultChatScreen.svelte:694-695` (stop adding pages beyond a bound, such as a multiple of `LEGACY_MOUNT_CAP`) and let older rows load as the reader scrolls instead; that is Tier 2 because it changes what scrolling back through history does.
- **`SideChatList`:** the smallest fix is to mount it only while the sidebar panel is open (`Sidebar.svelte:605`), which would move about 14.6 k nodes and roughly 0.35 s of long tasks off the character open and onto the sidebar open (the work moves; under the #1790 rule a change must also shorten what the reader waits for, and opening the sidebar would then wait for it). Windowing its rows like the shell's chat list is the larger change and is Tier 2 (folders, drag, edit mode and rename share the list). At about 0.08 s of first-paint difference (uncontrolled, see above) for a 200-chat character I recommend neither.
- **Recommendation: close #1961 with these findings** (the maintainer's decision, MC-11491 follow-up). Candidate follow-up only if wanted: a chat of several thousand messages on the Note 9, to turn the 5,000-row extrapolation into a measurement.

## Limits

- One phone, one build, one synthetic fixture; n = 3 launches per scroll chat, 3 per open, 3 sidebar opens in one launch, 2 switch launches. Rounds ran sequentially, not interleaved; CPU was 30.5-38.2 C at every launch (below the 42 C wait threshold), no thermal A/B was done.
- The frame rate is the page's `requestAnimationFrame` cadence during CDP-dispatched touch flings, not a display-level measurement; the median frame is 16.7 ms, so the figure mostly reflects the stalls. The fling speed (6,000 px/s) is a fast swipe, not a calibrated human one.
- **No control:** a downward pass with only the 30-row opened window mounted (`m.mjs` scenario `ctl`, written) was not run because the second lease request was granted phone 1 (not this ticket's) and was released unused. Whether a bounded window would raise the 39 fps is therefore not measured; only 301 against 501 rows is.
- The top-seek for each pass is a programmatic scroll jump, not a gesture; the number of seek steps (33 for SC500, 19 for SC300) is not a measure of anything.
- The sidebar-open timing measures a list that was already mounted (finding above), so it is not the cost of building 200 rows on demand.
- `elements` in the raw rows is `querySelectorAll('*')`; the figures above use `attachedAll` (every node type). PC findings count the same way (attached nodes) but the fixtures differ (wide-library PC fixture vs this synthetic one), so only the shape, not the absolute counts, is comparable.
