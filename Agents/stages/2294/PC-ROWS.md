DONE with gaps: S2a run (tray-unavailable note NOT RUN); S2b NOT RUN; P6/A8 run (hide and quit). Observations only, no acceptance judgement.

# PC rows P6 (A8) and S2a for #2294, commit 0aa4bedc3 (2026-12-18/19)

## Summary
- S2a: the Window and tray checkbox on Settings > Hotkey toggled through CDP mouse clicks; Rust state and `.desktop-shell.json` followed on and off. Tray-unavailable note: NOT RUN (page-side mock did not take effect).
- P6 hide: reply streamed 42 s through a hidden (tray-resident) window, completed, was written to store2 during the hidden period and survived a relaunch. No throttling signs in the page.
- P6 quit: measure `quit` 26 s into a stream; process exited in 104 ms; partial reply (500 of ~800 chars) was saved with an "Interrupted - the reply may be incomplete" note after relaunch.
- Caveats: `document.visibilityState` over CDP read `visible` while the window was hidden (as in S1); the hidden period covered only the last ~23.5 s of the 42 s stream (see Deviations).

## Environment
| Item | Value |
|---|---|
| Code | detached scratch worktree of 0aa4bedc3 at `...\s2tray\pc\src` (clean at build), junction node_modules; built with S1 recipe (`pnpm tauribuild`, then `cargo build --release --features custom-protocol,measure`), CARGO_TARGET_DIR = reused `...\s1shell\pc\target`; cargo 2m50 incremental, exit 0, finished 2026-12-19 00:01 local. Heavy slot A taken and released |
| Exe | `...\s1shell\pc\target\release\risuai.exe`, 84,955,648 bytes, SHA-256 FA02C42EA313DA1F08B7199190CF431E14EE842C33416707A836FAAFE19D5953 (overwrote the S1 exe in that target dir) |
| Profile | Sandbox `%APPDATA%` / `%LOCALAPPDATA%\io.github.yor42.risutanium`; same names as the S1 profile check (store2, `.desktop-shell.json` `{"closeToTray":false,"version":1}` from S1). Visible characters `Synthetic N`, persona `Synthetic User`, character "Synthetic 48" chat opened. Judged synthetic; no stop. Contents not compared |
| Containment | Node spawn shell:false; WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = CDP 9742 loopback, host-resolver-rules MAP * ~NOTFOUND EXCLUDE localhost/127.0.0.1, proxy 127.0.0.1:9 (lib.mjs from S1, copied). Input: CDP only (Runtime.evaluate, Input.dispatchMouseEvent, Input.insertText). Win32 read-only EnumWindows for window state. No OS input. No real keys, no RisuAI/Realm contact |
| Mock | `C:\Users\yor42\AppData\Local\Temp\mock-base.mjs` (existing, node-only, 127.0.0.1) on port 9481 = the URL already stored in the profile's Custom API preset (`http://127.0.0.1:9481/v1/chat/completions`, model `mock`, OpenAI-compatible, no key): `--reply-bytes 800 --chunk-bytes 10 --chunk-delay-ms 500` => ~80 SSE data chunks, one per ~500 ms, ~42 s total. No new mock written |
| Scripts / raw | `...\s2tray\pc\scripts\*.mjs` (s2a, s2a2, p6, p6chk, p6q, restore, memtree.ps1), `...\pc\out\` (mock.log, p6-hide-recorders.json, pids.txt, shots\) |

## S2a: Window and tray checkbox (Settings > Hotkey, `[data-part="settings-desktop-shell"]`)
Source: console log of `s2a.mjs`; shots `s2a-0-off.png` (shows Chat Bot page, from a first run where the Hotkey click missed), `s2a-1-on.png` (Hotkey page, section at bottom, checked), `s2a-2-off.png`.
| Step | Section DOM | measure_desktop_shell('state') | `.desktop-shell.json` |
|---|---|---|---|
| Open, default | "Window and tray / Keep running in the tray when the window is closed / / This device only." checked=false, no note, no failed | closeToTray false, pageReady true, quitting false, trayPresent false | `{"closeToTray":false,"version":1}` |
| Click (CDP mouse) on | checked=true, no unavailable note, no failed | closeToTray true, trayPresent true | `{"closeToTray":true,"version":1}` |
| Click off | checked=false | closeToTray false, trayPresent false | `{"closeToTray":false,"version":1}` |
Section text order seen: heading, checkbox label, device-only line (the empty segment between label and device-only line is the empty checkbox `span`/layout; not investigated).

- Tray-unavailable note: NOT RUN. I tried a page-side override of `window.__TAURI_INTERNALS__.invoke` returning `trayPresent:false`; the call still reached Rust (real state became closeToTray true, trayPresent true), so the note was not shown. The real prefs were reset to false afterwards (state/file confirmed false). No way found to force a failed tray build without code changes.
- Note: the checkbox in the Hotkey page is visible only through the Hotkey page being scrolled to its bottom; the `[data-part]` was found by CDP.
- S2b (native tray menu clicks, submenu rendering): NOT RUN. No OS input allowed; no safe read-only UIA/Win32 read of the tray menu was attempted.

## P6 (A8): streaming reply across a hidden period, tray mode on
Setup: Settings > Chat Bot > Model > "Response Streaming" was OFF in the profile; I switched it on through the UI (label click), restored it OFF at the end (confirmed before/after true/false). Tray mode set with `desktop_shell_set_prefs({closeToTray:true})` over CDP (S1 style), restored to false at the end (file `{"closeToTray":false,"version":1}`).
Page recorders (installed via CDP): MutationObserver on document.body (timestamps of DOM change batches), a 250 ms setInterval logging time drift and `document.visibilityState`.

### P6 hide (`out` console of `p6.mjs hide`)
Message typed through `Input.insertText` into the chat textarea, Send clicked. Mock log: POST /v1/chat/completions with stream:true at 15:04:10.76Z (all times UTC).
| Observation | Value |
|---|---|
| Hide action | `measure_desktop_shell('close')` at +18.8 s after Send: returned `{closeToTray:true, pageReady:true, quitting:false, trayPresent:true}`; +1.5 s: `Tauri Window` hidden, process alive |
| `document.visibilityState` while hidden | `visible` over CDP in all 306 ticks (also after close); `document.hasFocus()` false |
| Stream length | DOM updates 15:04:10.7 to 15:04:53.1 = 42.4 s (94 mutation batches); close issued about 18.8 s into it, so ~23.5 s of the stream arrived while the window was hidden |
| Chunk arrival gaps (DOM batches with gap > 150 ms) | before close (visible): n=35, median 513 ms, p90 516, max 1029. after close (hidden): n=46, median 510, p90 516, max 1032. The ~1030 ms gaps are two missed 500 ms steps in both phases |
| Timer drift (250 ms interval) | max observed interval 265 ms, 0 ticks > 400 ms, 224 ticks after close |
| Window after stream end (+~55 s) | still hidden, process alive; state unchanged |
| Reply complete? | Page shows 2 paragraphs, 601 + 197 chars (~800 incl. break); mock sized reply is 800 bytes. Persisted: store2 files were rewritten every ~0.55 s from 00:04:12 through 00:04:53.499 local (the whole stream, including while hidden from ~00:04:29.5), last write 00:04:53.499; no write between that and the later quit at 00:05:43.7 other than `store2-commit` and `.cookies`. After `measure quit` (14 ms exit) and a relaunch, the same two reply paragraphs (601 + 197 chars) and the user message "p6 synthetic message hide" were present |
| Anything lost? | Nothing seen: reply and user message present after relaunch |
Memory (private bytes, app process plus all descendant msedgewebview2 processes, `memtree.ps1`; observation only):
| Moment | Total | Note |
|---|---|---|
| before send (visible) | 538 MB (8 procs) | risuai 17, webview2 renderer-ish 273 and 178 |
| hidden +1.5 s | 485 MB | risuai 15, 217, 185 |
| hidden at stream end +~55 s | 491 MB | risuai 15, 225, 184 |
I did not take a long-term resident sample or a no-hide control; the before/after pair is the only data, and a rise/fall of ~50 MB between samples is of the same order as normal renderer variation (not characterised).

### P6 quit (`p6.mjs quit`, tray mode on, window visible)
- Second message sent at 15:06:09.6Z (mock log). `measure_desktop_shell('quit')` issued 26.3 s into the stream (15:06:35.9Z): returned `quitting:true`; process exit +104 ms (S1 range 63-84 ms for non-streaming reps); mock log shows `client-error ECONNRESET` at 15:06:36.0Z.
- Relaunch: user message "p6 synthetic message quit" and a reply of 500 chars ("[modk-reply] ... heath iris", ~50 chunks) are present, followed by an inline italic line "Interrupted - the reply may be incomplete" (screenshot `p6-quit-relaunch.png`/`r1.png`). MC-13303 behaviour: partial saved, no confirm shown.
- Memory before quit: 468 MB (8 procs).

## Deviations and notes
1. My "stream visible in page" wait looked for the literal `[mock-reply]`; the page renders it as `[modk-reply] amber birdh dedar ...` (the letter c shows as d in the displayed and persisted text, same after relaunch). Cause not investigated (a profile/display transformation, not the stream timing). The wait therefore ran its full 16 s before the close, which shortened the hidden part of the stream to ~23.5 s of 42.4 s. The reply's remaining ~19 s while hidden are not in question; the reply ended while hidden and the window stayed hidden ~55 s more.
2. `visibilityState` was `visible` while the window was hidden in both phases (over CDP); I could not separate "WebView2 stays visible when tao hides the window" from "CDP-attached pages are kept visible", as noted in S1. Timers and DOM updates ran unthrottled either way.
3. Tray mode set with the CDP command, not through the tray; closing the window was `measure('close')`, not the OS close button (no OS input).
4. Profile settings changed and restored: `useStreaming` OFF to ON to OFF (Chat Bot > Model, preset "Custom API"); closeToTray false to true to false (final file `{"closeToTray":false,"version":1}`). Left in the profile: two user messages and two replies in "Synthetic 48" Chat 1 (`p6 synthetic message hide`, `p6 synthetic message quit`; the second reply is truncated with the Interrupted note), plus the S2a toggles' file rewrite. Nothing deleted.
5. Slow-moving first S2a script run (before navigation fixed) found no section; reran after clicking the correct Hotkey entry. First mock was on port 6251 (stopped) before using 9481 so the preset URL did not need to change.
6. The S1 exe in `...\s1shell\pc\target\release` was overwritten by this build (S1 is finished and its scratch left in place).

## Cleanup
- Processes started by me: mock 4796 (port 6251, already stopped), mock 56348 (port 9481, stopped), app pids 54676, 52960 (both quit through `measure quit`) and 33820 (Stop-Process); `Get-Process risuai` empty afterwards. pids in `...\s2tray\pc\out\pids.txt`.
- Scratch worktree `...\s2tray\pc\src` removed (`cmd rmdir` of the node_modules junction first, `C:\Projects\RisuAI\node_modules\.pnpm` still present; `git worktree remove --force`; path gone). The ticket worktree `C:\Projects\RisuAI\.claude\worktrees\s2tray` `git status --short` empty. Heavy slot A released (dir absent).
- Scratch left: `C:\Users\yor42\AppData\Local\Temp\s2tray\pc` (scripts, out, shots, build.log, data).
- No repository files written.
