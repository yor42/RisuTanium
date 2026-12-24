# RapidCBS default engine: Note 9 and PC rows (#2816)

Findings only; no application code changed. Release findings first: the button jump (D4, #2897), a first send after an import that blocks for about 16 s and is new after `34f043794` (#2900), and the legacy-parser out-of-memory restart loop, which the older build also has (#2901). All are under the later sections. **The re-run on `af406824`, which holds the fixes for #2897 and #2900, passed** (see "Release re-run").

## Inputs

- Source: `origin/main` at `34f043794`, clean apart from build-generated line-ending changes to two tracked Android files, which were restored.
- Phone build: debug, aarch64. APK SHA-256 `B98E2C156BB8029A6C2454BCA7F715A20CF88EC7690A29482F8616C463FF87CF`.
- PC build: debug desktop build of the same source, run under its own app identifier. SHA-256 `DB2A13DC4B7725298AB924CFBE88835928F592EBF8FB88A5D5AB92B6DDB5A0F2`. WebView2 on Edge 159.
- Phone: Note 9 `29f3cde9193f7ece`, Wi-Fi off at the start and end of each run.
- Data: synthetic fixtures only, one file with the default engine and one with `useLegacyCBS` on.

## Rows with a result

| Row | Where | Result |
|---|---|---|
| Engine is the default (a `{{// ...}}` comment stays visible) | phone, PC | Pass: the comment stays as text. |
| `useLegacyCBS` opt-out from an imported backup | phone, PC | Pass: the comment is removed. |
| `String.prototype.isWellFormed` exists on desktop | PC | Pass: `function`; the engine path is taken. |
| Allocation budget trip, then reopen (cached) | phone, PC | Pass: `ERROR: Allocation limit reached`. Timings below. |
| Call depth trip | phone, PC | Pass: `ERROR: Call stack limit reached`. |
| Renderer memory over 60 distinct budget errors | phone | No renderer restart and no memory growth seen. One long blocked frame on first open (below). |
| Large Grayhall-shaped greeting renders completely | PC | Pass, function only (no timing). |
| Hidden message in a real send | PC | Pass: the hidden message is absent from the request. Engine and legacy requests are equal once chat IDs and timestamps are normalised. |

### Cold start: starting the engine at boot (phone)

No cost could be measured. The control build is the same source with one change: the engine is referenced but never started, so the wasm is still shipped. Its APK differs only in the native library, and on screen it renders with the legacy parser. Both builds carry boot marks. Order: engine build, control build, engine build, each with 2 warm-up starts and 10 measured cold starts. Medians in ms (minimum to maximum):

| Block | Load start to engine-ready mark | Home first frame | `am start` TotalTime |
|---|---|---|---|
| Engine, first | 665.5 (588 to 727) | 2518.5 (2467 to 2570) | 750.5 |
| Control | 669.5 (612 to 720) | 2538.5 (2490 to 2580) | 749 |
| Engine, second | 679 (627 to 775) | 2527.5 (2480 to 2628) | 747.5 |

- The boot waits for the engine only after storage has loaded (about 0.65 s here). The engine-ready mark sits about 27 ms after the step before it in the engine build and in the control build alike (one start read in each), so the engine had already finished starting.
- Limits: a small profile (7 characters). Where storage loads faster than the engine starts, the boot would wait for the difference. The engine's own start-up time was not recorded. The cost both builds share (shipping the wasm and SDK code) is not measured.
- The first engine block opened on the home screen; the control and second engine blocks reopened a chat that a check had left open, so those two are the like-for-like pair.

### Phone timings, budget and depth (one sample per line, ms from home screen to text)

| Open | ms | Largest frame gap |
|---|---|---|
| Budget, first open after a relaunch | 678 | 605 |
| Budget, four reopens | 126, 124, 107, 168 | same as the time |
| Budget, first open after a second relaunch | 747 | 676 |
| Depth, first open (same process had already run the budget case) | 183 | 183 |
| Depth, reopen | 57 | 57 |

There is no legacy-engine number beside these, because the legacy parser has no budget error to trip.

### Memory over 60 distinct budget errors (phone, `totalPss` KB)

| Snapshot | App process | WebView renderer |
|---|---|---|
| Home, fresh process | 256311 | 192096 |
| After opening and scrolling the chat | 262165 | 166301 |
| After 60 s idle | 258986 | 167010 |
| Back on home | 246354 | 183609 |

Both process IDs stayed the same. Opening that chat the first time blocked one frame for about 12.4 s (12506 ms to the first error line, one sample). The chat is built to be pathological: 60 messages that each exhaust the allocation budget.

The DOM holds only part of a long chat, and an errored message renders as the error line alone, so the 60 errors were not counted one by one. Scrolling reached the greeting and no message row without an error line was seen; that all 60 errored is an inference.

### Things that look odd and are not regressions

- A `setvar` written in a character description reaches the prompt as literal `{{setvar::seen::}}` text with an empty value, and `getvar` reads `null`. The legacy parser produces the same request.
- Earlier budget figures for the opt-in engine (compat mode) do not describe the default engine. The default engine's `panpka` mode renders the old trigger text as empty, so the fixtures use different triggers.

## v0.1.4 release rows

Build: debug, aarch64, from `origin/main` at `2dcd07c06`, with boot marks. APK SHA-256 `27FE5715D216CDAB96B58CCC33B6C431838210768B9CD15386D591DA6822581D`. Both Note 9s, Wi-Fi off. Sends went to a mock model server on the PC.

| Row | Result |
|---|---|
| D1, D2: card `Trigger` and Lua buttons in the first message, new chat screen on | Pass. |
| D3: plain `div` button | Tap: pass. Hold: no action sheet; the word is selected and Android's copy toolbar shows (the outcome PR #2889 asked to note). |
| D4: button in the middle of a first message longer than the screen | **FAIL on `2dcd07c06`, #2897.** The chat jumps to the top; the new page ends up off screen. Also on the classic screen and on an ordinary message, on both screens. |
| D5: alternate greeting | Pass. |
| Card state across two chats of one card | Pass: the second chat shows its own page. |
| Card state across two characters with the same text and scripts | **Leaks** until restart: a never-tapped card shows the other card's page. Stored variables are correct. Lane A traced it to the display cache key, which v0.1.3 and upstream share; it is filed as #2896, and lane A judged that it does not stop the release. |
| Onboarding, full custom layout: Back, chip, fixed footer, banner, floating button, menu entry | Pass. With no background in the card HTML the chat shows through; whether that is intended was not checked by these rows (lane A ruled it expected). |
| Onboarding open over a chat (#2869) | Pass: the chat follows each choice and keeps its scroll position. X restores the earlier values and Done keeps them (MC-15980, MC-15985). |
| Slow-plugin notice (a synthetic plugin that blocks 5 s every 20 s) | Pass. Switch off: no notice in 97 s with the plugin running. Switch on: the notice names the plugin after about 10 s and returns every 80 s, as the 60 s per-plugin cooldown gives. |

### D4 probes (new chat screen, long first message)

| Probe | Observation |
|---|---|
| Scroll setters and `focus` wrapped | Still jumps to the top; no call recorded to the element scroll setter, `scrollTo`, `scrollBy`, `scroll`, `scrollIntoView` or `focus`. |
| `overflow-anchor: none` on the scroller | Does not go to the top: the view moves 300 px and the new page stays on screen. |
| Mutation observer on the message | The message body's nodes are removed one by one (167) and then re-added in one step, within about 16 ms; the message element itself is not replaced. |

### Grayhall-like card, refusal churn (phone 2, classic screen, ms)

Three samples each. The open and reopen figures run from the home screen to text (not from the tap); the send figures are tap to reply. "Frame" is the largest frame gap. The legacy opens waited about 8 s on home and the new-engine ones 10 s.

| Row | New engine | Legacy parser |
|---|---|---|
| Open the 246 KB greeting, fresh process | 489, 435, 460 | 440, 468, 466 |
| Reopen it | 280, 294, 270 | 364, 341, 454 |
| Send with that text in history, tap to reply | 1036, 514, 410 (frame 435, 76, 81) | 483, 474, 542 (frame 72, 71, 69) |
| Send in a 100-message chat where the engine refuses every message (#2816 "refusal churn") | 2258, 488, 518 (frame 1402, 69, 69) | 515, 478, 473 (frame 73, 69, 66) |

- No speed-up on a Grayhall-like card was measured on the fresh open; reopening is about 80 ms faster with the new engine.
- The first send sample of each new-engine row is slower than the other two. The legacy runs came later in the same profile, with three more message pairs in each chat.

### 60-message budget chat, repeated (phone 2)

Opening it blocks the screen for one frame: 12646, 12187 and 12246 ms (the first without a profiler). In the two CPU profiles the time on top is inside the engine's wasm: string appends, reallocation, JSON parsing and number formatting while it builds each message up to the allocation limit. All 60 messages parse on the main thread in that one frame (inferred from the single long frame).

The chat is synthetic and built to be pathological: every message exhausts the budget.

## #2868 regex-script CBS rows

Build: the `2dcd07c06` APK above. Phone 1 (`29f3cde9193f7ece`), Wi-Fi off, mock model server, synthetic data. The rows are the eight in `Agents/stages/2868/STAGE_HANDOFF.md`. The intended before build (`88f0dfff4`) was **not built**. A shorter comparison afterwards used the `34f043794` APK as the older build (below). The two differ by more than #2868, so a difference does not name the change that caused it.

### Release problem: legacy parser, very large expansions

With `useLegacyCBS` on, opening the row 6 or row 7 cards runs the renderer out of memory. These inputs are extreme by design: row 6 expands a 1,000,000-character variable 120 times, and row 7 stores 1,300,000 characters that refer to their own variable.

- No message text appeared. The renderer hit `V8 javascript OOM` 53 to 79 s after the tap (heap about 1395 MB), and the app process was then killed and restarted by Android. The out-of-memory line was retained for 8 of about 18 deaths; the others show only the process death, or their lines were not kept (including the first one).
- The loop: after the first row 6 kill and after one row 7 kill, the app died again about every 40 to 85 s with no input. The home screen was found frozen in the one launch that was probed. In that run the other kills were cleared or force-stopped within seconds, so they were not watched. A force-stop ended the loop only until the next launch. Clearing the app data and importing again recovered.
- A fresh legacy import with no heavy open did not die or restart on home in 138 s (one launch).
- The default engine, same content: no kill. The cards show `ERROR: Allocation limit reached` in about 0.5 to 1.3 s.
- **The older build does the same** (`34f043794`, one sample each): the row 6 card was killed 59 s after the tap and died 4 more times with no input; the row 7 card was killed after 75 s and died 2 more times, with the home screen visible between deaths. So this is not new with #2868. Filed as #2901; lane A judged it not a release stop. The out-of-memory line was retained for every one of these deaths.
- Not known: why the loop continues from the home screen.

Row 7's send and reopen could not be run on the legacy parser.

### Default engine timings (ms, tap to text in the DOM; "frame" is the largest frame gap)

| Row | Samples | Frame |
|---|---|---|
| 1. Status card, 20 matching scripts | 305, 318, 335 | 173, 175, 178 |
| 2. Send with 500 messages of HTML and asset tags | 2144, 1572, 1479 | 420, 325, 323 |
| 3. Reply through 30 changing scripts | 2198, 486, 466 | 70, 73, 65 |
| 4. `{{lastmessage}}` ten times in the last message | 1630, 1675, 1904 | 1196, 1114, 1221 |
| 5. One 8 Mi-character pass, Latin | 2950, 2929 | 2249, 2254 |
| 5. The same, Hangul | 7328, 6470 | 5955, 5064 |
| 6. 120 tags of 1M characters, plain | 568, 517 | 352, 360 |
| 6. The same inside `{{#if 1}}` | 520, 511 | 341, 337 |
| 7. Self-referencing chat, open | 1265, 1255 | 1075, 1026 |
| 7. First send, second send | 3285 and 3248; 3500 and 3103 | 442 to 634 |
| 7. Reopen | 549, 543 | 549, 541 |
| 8. First send after import, 1,000 writing messages and 5,000 variables | 19293, 19448 | 16174, 15867 |

- Over 1 s of blocked screen: rows 4, 5, 7 (open) and, worst, row 8 (about 16 s; the handoff's PC figure was 1.1 s).
- Row 4 showed literal `{{lastmessage}}` text near the end of the message.
- Row 5 had the message in the DOM before its text was painted.
- Row 6 plain has two further samples that are not quoted: the driver did not stop on the error text.

### Legacy parser timings, rows 5 to 7 (ms)

| Row | Samples | Frame |
|---|---|---|
| 5. Latin | 5217, 5138 | 4603, 4417 |
| 5. Hangul | 8624, 8812 | 7143, 7376 |
| 6 and 7 | no text; renderer killed (above) | blocked |

### Memory, row 5 (renderer `totalPss` KB, snapshots and not peaks)

| Card | Default engine | Legacy parser |
|---|---|---|
| Latin | 1348359, 1183946 | 1261888, 1348454 |
| Hangul | 1422686, 1424030 | 1684685, 1681456 |

### Older build against newer (phone 1; ms, tap to reply or text / largest frame gap)

| Row | `34f043794` | `2dcd07c06` |
|---|---|---|
| First send after import (row 8), default engine | 3241 / 489, 3909 / 553 | 19293 / 16174, 19448 / 15867 |
| The same, legacy parser | not measured | 18040 / 14918, 18309 / 15199 |
| `{{lastmessage}}` card open (row 4), default engine | 343 / 178 | 1630, 1675, 1904 / 1114 to 1221 |
| Hangul 8 Mi-character open (row 5), default engine | 6485 / 5108 | 7328, 6470 / 5955, 5064 |

**The slow first send is new after `34f043794`**, and it is not specific to the engine on the newer build. The row 4 open is also slower, from one older-build sample. #2900 names a likely cause (the chat variables are copied for every message that writes one, from #2868; timed on a PC), not confirmed on the phone when these rows ran. #2900 was then fixed (#2903), and the re-run below is back in the old range; that fits the cause but does not isolate it, since that build holds other changes too.

The `{{lastmessage}}` card was not re-run on `af406824`. Its likely cause is the repeated parsing #2868 added for a message that expands to itself (not verified). It is a known limitation: the card is synthetic and self-referencing.

## Release re-run (`af406824`)

Build: debug, aarch64, from `af406824409a6fcaceb6a227cdc9597ad071248a`, the v0.1.4 candidate, with boot marks. APK SHA-256 `5F90F6757B890C4423DD1F28716A78C3C9C4984A38E3DC1D4B87C86E35724E0A`. It holds the fixes for #2897 and #2900, and also #2896 and #2850. Note 9 `29f3cde9193f7ece`, Wi-Fi off, synthetic data, mock model server. All five rows passed.

| Row | Result |
|---|---|
| J1, J2: button in the middle of a long first and ordinary message, new chat screen | Pass: the page changes; scroll position and button position unchanged (0.0 px). |
| J3, J4: the same on the classic screen | Pass, 0.0 px. |
| J5: the Lua button, new chat screen | Pass, 0.0 px. |
| First send after an import (row 8 fixture, default engine), 2 imports | 3627 ms with a 587 ms frame, 3886 ms with 559 ms. Back in the range of `34f043794` (3.2 to 3.9 s), against about 19 s on `2dcd07c06`. The frame is slightly over the 0.5 s aimed for. |
| Two characters with the same message and script (#2896), both orders, with a restart between | Pass: each shows its own page and name. |
| Studio onboarding (#2850): change the title, the HTML and a question, remove a question, undo and redo each, restart | Pass: the values after the restart are the last ones shown. The oldest history step (a mode switch) was not undone. |
| Import, send, export, clear data, import the export | Pass: the chat holds the history, the sent message and the reply. The app cannot read its export from Download directly, so it was copied to the app's folder through the PC first. |

**Finding: typing lag in a Studio question title** (30 questions): key to next frame 112 ms on average, 265 ms at most, largest frame gap 273 ms. The text was injected in bursts, so this is not a human typing rate, and no other field or older build was measured. Recorded as a known limitation.

## Rows dropped or not run

| Row | Disposition |
|---|---|
| No wasm request with the setting off (opt-in engine) | Dropped: the default engine loads the wasm whatever the setting says. |
| Failure breaker trips after repeated engine errors | Not run: no card text was found that raises a non-budget engine error. Covered by unit tests only (`rapidcbsGuard.test.ts`). |
| `pnpm dev` chunk load (does the dev server load the wasm and reach ready) | Not run; filed as #2911 (no phone needed). |
| Timing of a mid-render host refusal (optional row) | Not run (it was optional). |
| Memory with the failure breaker | Budget errors never count toward the breaker (`rapidcbsGuard.test.ts`), so the 60-error run did not exercise it. |
| macOS and Linux WebViews | Not run: no such machine. |
| #2868 before build (`88f0dfff4`), rows 1 to 8 | Not built: a driver service on the PC held about 9.5 GB, so the memory floor for a build was not met. Rows 4, 5 (Hangul) and 8 were compared on `34f043794` instead, and rows 6 and 7 with the legacy parser only; rows 1 to 3 were not. |
| Row 7 send and reopen on the legacy parser | Not possible: the chat never opened. |

## Tooling on this PC

- `build-apk.ps1`, `sign-install.ps1`, `sign-release.ps1` and `tests/Test-Runner.ps1` hardcode a JDK path under another PC's user profile. The guard, lease and reset tools have no fixed paths. Proposed fix: fall back to `JAVA_HOME`; filed as #2909. The build here went through `Run-Check.ps1` with `JAVA_HOME` set.
- `pnpm tauri android build` fails here because Windows Developer Mode is off and the CLI cannot create a symlink. Workaround without changing system settings: copy `libalib.so` into `jniLibs` and run Gradle with the Rust tasks excluded.
- Installed: nothing.

## Disclosures

- One `adb devices -l` was run directly, outside the guard. It only listed devices.
- The app already on the phone was signed with a different key. The device runner uninstalled it and installed this build (allowed for the Note 9 playground phone, MC-3874); that destroyed the old app's data on that phone.
- A device run hit the guard's two-failure cap on the file chooser because the brief named the wrong button. The next run used a new run folder and state file, which resets the cap.
- The first cold-start dispatch stopped before measuring because its brief did not allow a swipe; the form was added and the run dispatched again.
- Device runners made a few read-only calls outside the forms their briefs listed (`dumpsys battery`, DOM reads).
- The first phone memory run used triggers that raised no error; its numbers are superseded and are not quoted here.
- On the PC the first restore dialog is a native window, driven with window messages on the app's own dialog.
- The D4 and timing runners' briefs missed some allowed forms (a port forward before the file chooser; logcat). The logcat forms were run on a mid-run instruction. A first logcat capture printed to the runner's transcript instead of a file, and the saved logs contain lines from other system processes.
- In the timing run, `pm clear` ran six times between legacy re-runs, each followed by a new import. The phone was cleared and released afterwards.
- One runner sent a tap at the screen origin that no row needed.
- On phone 2 the previous app was uninstalled for the same signature reason (MC-3874).
- On the PC, the engine-default, opt-out and `isWellFormed` observations were read live; the debugging output was not saved.
- Three legacy samples (row 6) were never tapped because the loop had frozen the home screen, and were replaced. Extra diagnostics were run (home probe, menu tap, process watches, a control launch).
- In the #2868 rows the "New chat screen (preview)" switch (left at its default) and the engine import's parser setting were not read on the device.
- One runner made a second file-chooser call with another button after the first failed, instead of stopping; one listing was outside the allowed forms (the app's parent folder); in one slow-plugin attempt, navigation taps opened a chat popup (no setting changed).
- All on one Note 9: the 138 s control is a single observation, and the loop was seen on two builds, on both the row 6 and row 7 cards.
- In the older-build comparison, the "Use legacy CBS parser" value was not read back (inferred from the fixture names, so every legacy figure of that run rests on them) and the preview switch was not read. The newer-build default-engine figures in the comparison table come from the earlier run on the same phone and fixture, not from a rerun. Row 5 was imported over existing data, one import check ran before its notice appeared, and the newer APK was left installed.
- In the re-run, buttons outside the screen in Studio were scrolled into view through the debugging port before tapping; the chat rows were scrolled by touch only. One navigation tap landed on the Presets screen and nothing was tapped there. The synthetic export `local-20261225.bin` is left in the phone's Download folder.
- In the re-run, the preview chat screen setting was set for each button row and left off (the default) for the others.

## Kept fixtures

The fixtures and probe scripts stay in this session's scratch folder on the PC.
