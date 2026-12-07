# Findings 2026-12-07: heavy-card chat profile (#1462)

Measurement only; no product change. A synthetic heavy card was profiled against a light control on the PC (best-case hardware) and on a Note 9, for three of the maintainer's MVP symptoms: a grey spinner for a few seconds before a sent message appears, FPS drops on fast typing, and freezes on rapid menu switching. Perf bars are soft (MC-7895). Ratios and memory come first, and every number names its hardware. Follows #1457 (`risuChatParser` CBS at 0.4-3 % of row time; not the cause).

## Verdict

1. **The send spinner is Lua work that runs before the message is appended.**
   - Note 9, click to user message visible: 2,190 ms on the heavy card vs 39 ms on the light one (56x). The request leaves at 5,269 ms vs 168 ms.
   - PC: 559 ms vs 5.5 ms; the request leaves at 1,173 ms vs 36 ms.
   - In that window the input triggers run every Lua script's `onInput`, then the Lua `editInput` listener, CBS and the `editinput` regex scripts. Only after that is the message pushed (`sendCharacterMessage.ts`).
   - The spinner is the stop button's `.loadmove` ring, which comes on soon after the click: median 2.5 ms (heavy) and 1.7 ms (light) on the PC, 19.7 ms and 10.3 ms on the Note 9, 27 ms at most in any rep. The ChatBody grey ring never showed in 12 PC sends.
   - Lua (wasmoon, on the main thread) is 45.4 % of busy main-thread time over a heavy send on the Note 9 and 50.9 % on the PC. On the PC it is 66.5 % of the click-to-visible window and 71.9 % of visible-to-request.
2. **The Lua share is card-dependent; the mechanism is not.**
   - The engine already skips a mode for which a script has no handler or `listenEdit` listener (`runScripted`, `scriptings.ts`), so the time is the scripts' own work.
   - In this fixture, `onStart`, `onInput` and `onOutput` call `getFullChat`. That API `JSON.stringify`s the whole chat (1.4 MB here) and decodes it with json.lua in interpreted Lua on every call.
   - The fixture attaches the same 2,003-line script to 4 `triggerlua` triggers (start, input, output, manual). A `triggerlua` trigger skips the trigger mode filter (`triggers.ts`), so on every send each of the 4 copies runs its `onInput`, and each `onInput` calls `getFullChat`. A card with one Lua trigger would run that work once, so this fixture's Lua share is likely several times what a one-script card pays (INFERRED; not measured with one copy).
   - The wasm is not symbolized, so the profiles cannot split the decode from the scripts' loops. Follow-up #1464 measures this first.
3. **The streaming reply also pays an animation-hold rescan per mutation.**
   - `cardAnimationHold` calls `getAnimations({ subtree: true })` on every DOM mutation of an off-viewport streaming row: about 1,000 calls per reply, taking 0.7-0.9 s per send on the PC.
   - It is the top self-time function in the PC send profile: 22 % of busy time on the light card, 11.6 % on the heavy one.
   - Follow-up #1465.
4. **Menu freezes come from the style/layout of a heavy page, and from the full chat rebuild after a settings change.**
   - Plain Settings open and close, heavy vs light: 1.6x task time on the PC and 1.4x on the Note 9. The PC trace puts 44.8 % of that row in style recalc.
   - On the Note 9, 53 % of the heavy row's busy time is self time in one minified function, the scroll and viewport reader of `SidebarRail.svelte` (`readViewport`: `scrollTop`, `clientHeight`). That is the forced layout flush after the chat reappears (INFERRED: its body only reads layout properties).
   - Changing any setting before closing remounts every chat row. Heavy, with a toggle in each cycle: the longest task reaches 1.5 s on the PC and 1.85 s on the Note 9. Follow-up #1466.
5. **Typing is not card-dependent in this fixture.**
   - Key to next frame on the Note 9: median 9.4 / p95 16.9 ms heavy vs 8.8 / 16.5 ms light. PC: 6.9 / 14.9 vs 7.0 / 14.7.
   - Each keystroke runs the textarea autoresize (`updateInputSize`, 3 layouts per key). That is the top self-time function in typing (11.6 % of busy on the PC heavy row).
   - The heavy card doubles task time on the phone (13.8 s vs 6.3 s over 200 keys), but frames stay mostly on time: 10 vs 4 dropped frames over 200 keys.
   - No follow-up: the maintainer's typing drops did not reproduce strongly here. A real card whose CSS is costlier per layout could differ (see Limits).
6. **The sanitizer runs twice per row render.**
   - DOMPurify (`Jt` plus `clone` self time) takes 4.5 % of PC heavy send busy time and about 11.3 % of light.
   - Follow-up #1467. It touches a sanitizer enforcement point, so it gets an Opus Gate 2 under MC-912.
7. **Not the cause:** DBState and dirty tracking (about 0 % in every PC row at 100 µs sampling), autosave/commit (0.9 % heavy send, 7 % light send), CBS (2.2 %), regex scripts (2.4 %) and the non-Lua trigger engine (1 %).

## Ranked causes (heavy send, the main symptom)

| Rank | Phase | PC share of busy | Note 9 share of busy | Follow-up |
|---|---|---|---|---|
| 1 | Lua (wasmoon on the main thread: trigger `onInput`/`onOutput`, `listenEdit` listeners) | 50.9 % | 45.4 % | #1464 (measure, then the `getFullChat` decode) |
| 2 | Native/other, of which `getAnimations` from `cardAnimationHold.scan` | 19.9 % (`getAnimations` 11.6 %) | 13.4 % program/native | #1465 |
| 3 | Markdown and sanitizer (DOMPurify twice per row) | 13.9 % | not separable (no source maps) | #1467 |
| 4 | Svelte reactivity | 7.8 % | not separable | none |
| 5 | Regex scripts, CBS, trigger engine, GC, autosave | 2.4 / 2.2 / 1.0 / 1.0 / 0.9 % | not separable | none |

On the Note 9 the JS chunk that bundles the parser, scripts and triggers (`database.svelte-*.js`) takes 24.6 % of busy time; the minified build gives no finer split.

## Measurements

### Hardware and builds

- **PC:** Intel Core i9-13900KF, 63.8 GB RAM, RTX 3090, Windows 11 Pro 10.0.26300, Chrome 158.0.8127.108. Production web build of origin/main `6285db882` with `VITE_RISU_MEASURE=1` and source maps, served by the Node server. The viewport emulated a phone (360x740, DPR 2.8125, touch). Throttled cross-checks ran with CDP `setCPUThrottlingRate` 4 and 6.
- **Note 9:** phone 2, SM-N960N, Android 10, WebView Chrome 156.0.8078.47. Release-kind APK of `6285db882` without the measure flag, test-signed (SHA-256 `5F0C30C2…BB5`). Wi-Fi off; the mock was reached through adb reverse. CPU temperature 31.6-39.1 °C at the row starts (recorded only, no thermal gating).
- **Screen:** the legacy `DefaultChatScreen` on both. It is the default; ChatShell runs only with its preview toggle on.

### Fixture (synthetic, seed 1462)

| Character | Contents |
|---|---|
| HEAVY1462 | 80 KB of card CSS (231 rules: `:has`, `:nth-child`, filters, backdrop-filter, keyframes, variables) in an 80 KB background HTML; 40 triggers (10 each start/output/input/manual; 4 of them are `triggerlua` triggers carrying the same script); a 2,003-line Lua script (68 KB) with `onStart`/`onInput`/`onOutput` and four `listenEdit` listeners; a 400-message chat (1.46 MB, median 3.6 KB per message, 99 with macros); 300 lorebook entries; 60 regex scripts; 4 modules carrying lore, regex and triggers |
| LIGHT1462 | the same chat, with none of the heavy features |

- The mock streams a 4,000-byte reply in 4-byte chunks.
- Generator: `gen-fixture.mjs` in the run's scratch folder, not committed. `.bin` SHA-256: PC copy `ba3fe7d1…2cad`, phone copy `3fd59e51…c53a` (the only difference is the mock URL).

### Send (median of 3 warm reps, ms)

| Row | PC heavy | PC light | Note 9 heavy | Note 9 light | Note 9 / PC (heavy) |
|---|---|---|---|---|---|
| Click to user message visible (cold first send) | 665 | 7.1 | 2,543 | 39 | 3.8x |
| Click to user message visible (warm) | 559 | 5.5 | 2,190 | 39 | 3.9x |
| Click to request at the mock | 1,173 | 36 | 5,269 | 168 | 4.5x |
| Main-thread task time, send + stream | 13,530 | 3,740 | 24,077 | 10,177 | 1.8x |
| JS heap start / end MB | 36.7 / 64.1 | 37.6 / 52.7 | 43.8 / 61.3 | 39.5 / 47.8 | |

- Note 9 PSS after the send rows: 229 MB heavy vs 225 MB light, against 199 MB for an empty profile.
- PC throttled heavy: visible after 11.2 s at 4x and 10.5 s at 6x. Lua stays at about half of busy time.
- Cold minus warm on the PC is about 105 ms, the cost of creating the Lua engines (cached per mode and script).

### Typing (200 characters at about 15 per second)

| Row | PC heavy | PC light | Note 9 heavy | Note 9 light |
|---|---|---|---|---|
| Key to next rAF, median / p95 ms | 6.9 / 14.9 | 7.0 / 14.7 | 9.4 / 16.9 | 8.8 / 16.5 |
| Long tasks | 0 | 0 | 13 | 10 |
| Dropped frames (rAF gap > 25 ms) | 0 | 0 | 10 | 4 |

- On the PC, style and layout are 23.5 % of typing task time by the performance metrics and 40 % by the trace.
- The PC drove the keys with `dispatchKeyEvent` and the phone with `insertText`, so the rows are close but not identical.

### Menu and character switch

| Row | PC heavy / light | Note 9 heavy / light |
|---|---|---|
| Settings open and close: task time | 1,742 / 1,080 ms (20 switches at 3/s) | 13,443 / 9,931 ms (20 cycles at 1/s) |
| Settings close after a toggle: longest task | 1,487 / 430 ms | 1,852 / 657 ms |
| Settings close after a toggle: settle p95 per switch | 1,445 / 704 ms | 1,867 / 747 ms |
| Character switch, chat visible | 300 / 71 ms | 1,814 / 434 ms |

Switch rates differ between the two devices, so compare the per-switch values, not the totals. On the PC the sidebar toggle alone is cheap (no long task at 1x). Switching sidebar panels grows the DOM from 20k to 100k nodes on the heavy card.

## Corrections made during the run

- **Wrong premise in an offered follow-up.** "Skip idle Lua calls" was offered on the premise that Lua runs without handlers. The source shows the engine already skips absent handlers, so it was replaced by #1464 after asking the maintainer.
- **Wrong detail in that ask.** The question said the fixture's `editDisplay` listener calls `getFullChat`. It does not: `onStart`, `onInput` and `onOutput` do. `editDisplay` runs per rendered message with string work only. The decision does not depend on it.
- **Assumed default shell.** The brief assumed the new chat shell; the trace found the legacy screen is the default, and the rows measured that.

## Limits

- One synthetic card, with its Lua script attached 4 times (see Verdict 2). How much the Lua and the CSS cost depends on the fixture; real community cards differ in which APIs they call and how costly their CSS is per layout.
- n = 3 per row; ranges are in the raw tables. The phone APK has no source maps, so phone attribution is by chunk, Lua wasm, GC and native only.
- Lua wasm is not symbolized: there is no time per Lua function or per API call (#1464 step 1 adds it).
- The `$state.snapshot` partition rebuild on a character switch was not visible at 100 µs sampling. Its cost is unknown, not zero.
- PC throttling is not a phone: the throttled menu rows were non-monotone. The Note 9 is one device class.
- Not run: a cold page load on either device; sidebar-only menu variants and throttled configs on the phone; a Tab S9 row (not needed).

## Device and network record

- **Note 9 phone 2, four leases.**
  - Run 1 stopped: the installed app had another signer, and the permission classifier denied the MC-3874 uninstall.
  - Run 2: the maintainer approved the uninstall. The pinned APK was installed, but the app cannot read `/sdcard/Download`.
  - Run 3: the page cannot fetch from 127.0.0.1 reverse ports.
  - Run 4: complete. The maintainer ruled, for this run only, an in-page File over CDP with the fixture bytes passed as a CDP argument into the app's own Load Backup input. The file chooser was intercepted throughout and no native picker opened.
  - Every run ended with the helper's census and release, and phone 2 ended clean. Phone 1 was held for seconds only, so that phone 2 could be granted, and nothing ran on it.
- **Network.** No request reached RisuAI, Realm or Discord. The PC proxy belt refused the app's own first-run fetches to cdn.jsdelivr.net, openrouter.ai and raw.githubusercontent.com.

## Evidence (scratch, not committed)

All under `%TEMP%\risu-b715\1462\`:
- `trace-result.md`: the static trace of the send, typing, menu and save paths.
- `pc-result.md` plus `pc\out\` (tables, rows, CPU profiles, traces, diagnostics) and `pc\gen-fixture.mjs`.
- `n9\run4\n9-result.md` plus `n9\run4\rows\` and `adb-commands.log`; runs 1-3 in `n9\run1..3`.
- `build-result.md`: the APK build.
- `issues\*.md`: the follow-up issue bodies.
