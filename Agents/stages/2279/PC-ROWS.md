PASS (P1, P2, P3, P3b, P4, P5, P8); P6 NOT RUN; see Deviations. Observations only, no acceptance judgement.

# PC rows for #2279 N3-S1, commit 3d3582d9d (2026-12-18)

## Summary
Every run row except P6 ran and behaved as the design describes. The main caveats: the page-side delay hook (used for A5b and P3b), the edit-survival rows not separating the handshake from the save loop's own write, and `.desktop-shell.json` being created in the sandbox profile by `desktop_shell_set_prefs`.

## Environment
| Item | Value |
|---|---|
| Code | detached scratch worktree `...\s1shell\pc\src` at 3d3582d9dbd1b27907ad59856aac7f9ba51d507f, `git status` empty at build. Removed at the end with `git worktree remove --force` after `cmd rmdir` of the node_modules junction (shared `C:\Projects\RisuAI\node_modules` intact, `.pnpm` still present) |
| Build | `pnpm tauribuild` (vite, 17 s) then `cargo build --release --features custom-protocol,measure`, `CARGO_TARGET_DIR=...\s1shell\pc\target`; cargo 4 min 03 s; finished 2026-12-18 22:08:55 local. Heavy slot A taken and released |
| Exe | 84,909,568 bytes, SHA-256 5FD71C24A3DDA03DD6191B8FC27238048B88B04EF22406D257471A362C0C22BD, home screen version 0.1.3-up2026.10.295 |
| Profile check | Declared sandbox `%APPDATA%` and `%LOCALAPPDATA%\io.github.yor42.risutanium`. Top-level names vs the 2026-12-14 findings: new `modeldata` (litellm.json and openrouter.json, public model catalog cache, written 2026-12-14 16:13) and `.folder-roots.grants.json` (19 bytes); both are app-written files (src-tauri `folder_fs/grants_file.rs`, `ts/storage/tauriAtomicWrite.ts` reference them). Content: 1492 store2 entries, visible characters `Synthetic N`, persona `Synthetic User`, conversations named `PC4/PC5/pc8 synthetic ...` (other sessions' earlier synthetic runs); stores last written 2026-12-18 19:16. Judged synthetic; I did not stop. Contents beyond names/sampling were not compared. No `.desktop-shell.json` at start |
| After run | Same names plus `.desktop-shell.json` (`{"closeToTray":false,"version":1}`, created by the first `desktop_shell_set_prefs`; I deleted nothing). No stray `.desktop-shell-*.tmp` |
| Containment | Node `spawn` (shell:false), `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` = CDP 9742 loopback, `--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE localhost,127.0.0.1,*.localhost`, `--proxy-server=http://127.0.0.1:9`. Same recipe as 2026-12-14; effective host-resolver value not read back. WebView2 traffic only; native-side requests not observed. No RisuAI/Realm contact by me |
| Input | CDP only (Runtime.evaluate, Input.dispatchMouseEvent inside the page, Page.reload). No OS keyboard/mouse input, no window messages. Win32 read-only calls (EnumWindows, IsWindowVisible, IsIconic, GetClassName/GetWindowText) to read window state |
| Edit mechanism | Chat message edit UI (pencil, textarea, pencil again) on the second-newest rendered message of the open synthetic character chat "Synthetic 49"; marker `EDIT-Qnn`/`EDIT-Cnn` prepended. Survival checked by relaunch, Roleplay, "Synthetic 49", body text contains marker. Note: first attempts edited an off-window (oldest rendered) message, so my first survival checks were invalid; those runs were discarded and redone |
| Probes | Page-side (console.debug via CDP): `desktop-quit-requested` listener, `risu-launch-inputs` listener, `window.fetch` wrapper logging `desktop_quit_confirm` / `desktop_shell_page_ready` (the `window.__TAURI_INTERNALS__.invoke` wrapper never saw the confirm, so I wrapped fetch instead). Scripts: `...\s1shell\pc\scripts\*.mjs`; raw rows `...\pc\out\*.txt, p3-quit.jsonl, p3-close.jsonl` |

## P1 (A1, A2, A7) and P2 (A3)
Source: out\p1.txt, out\p1c.txt.
| Step | Observation | Result |
|---|---|---|
| Prefs file at start | ABSENT (default) | n/a |
| P1a default, `measure_desktop_shell("close")` | returned `quitting:true`; process exit +21 ms (clean state, nothing dirty) | PASS |
| P1a window hidden | Not sampled in that run (exit too fast). Separate run with a page-side 3 s hold on the confirm (delay hook, see Deviations): `Tauri Window` vis=False at +612 ms, process exit +3050 ms | PASS (with hook) |
| P1a relaunch | new pid, window visible, state `{closeToTray:false,pageReady:true,quitting:false,trayPresent:false}` | PASS |
| P1a no tray | `trayPresent:false` in default mode | PASS (A7 only as "tray absent"; tray build failure is NOT RUN) |
| P1b `desktop_shell_set_prefs({closeToTray:true})` | `{closeToTray:true,trayPresent:true}`; file `{"closeToTray":true,"version":1}` | PASS |
| P1b `close` in tray mode | process alive after 1.8 s, `Tauri Window` hidden, state `pageReady:true, quitting:false, trayPresent:true`; `document.visibilityState` read `visible` over CDP while the window was hidden | PASS |
| P2 second launch (no args) | second pid exit +38 ms; first instance alive, `Tauri Window` visible, state unchanged | PASS |
| Restore | `set_prefs(false)` -> `{closeToTray:false,trayPresent:false}`; final file `{"closeToTray":false,"version":1}` | done |

## P3 (A4, A5b): 10x quit, 10x close, exit mode (closeToTray false)
Each rep: one synthetic message edit through the chat UI, then the action invoked in the same millisecond (edit-click to action gap 0 ms, bound 200 ms), relaunch, edit checked. Latency = action call to process exit. "Confirm" = `desktop_quit_confirm` fetch seen at +50..65 ms and exit before ~9 s; no rep came near the watchdog (about 10 s). `quit-requested` reached the page at +8..13 ms in every rep. Page `visibilityState` at the quit-requested event and at the confirm was `visible` in every rep (CDP-attached page; the window was hidden by Rust by then, see P1/P4 win state).

quit (out\p3-quit.jsonl):
| rep | latency to exit ms | confirm at ms | linger confirm->exit ms | exit via | edit survived |
|---|---|---|---|---|---|
| 1 | 72 | 59 | 13 | confirm | yes |
| 2 | 78 | 57 | 21 | confirm | yes |
| 3 | 70 | 58 | 12 | confirm | yes |
| 4 | 65 | 49 | 16 | confirm | yes |
| 5 | 63 | 51 | 12 | confirm | yes |
| 6 | 68 | 51 | 17 | confirm | yes |
| 7 | 69 | 60 | 9 | confirm | yes |
| 8 | 69 | 57 | 12 | confirm | yes |
| 9 | 76 | 60 | 16 | confirm | yes |
| 10 | 66 | 54 | 12 | confirm | yes |

close (out\p3-close.jsonl):
| rep | latency ms | confirm at ms | linger ms | exit via | edit survived | note |
|---|---|---|---|---|---|---|
| 1 | 69 | 51 | 18 | confirm | yes | |
| 2 | 65 | 51 | 14 | confirm | yes | |
| 3 | 77 | 58 | 19 | confirm | yes | |
| 4 | 77 | 61 | 16 | confirm | yes | |
| 5 | 3093 | 62 | 3031 | confirm | yes | second close at +1020 ms returned `quitting:true`, process still alive; exit only after the 3 s page-side hold (delay hook) |
| 6 | 84 | 65 | 19 | confirm | yes | |
| 7 | 63 | 52 | 11 | confirm | yes | |
| 8 | 73 | 59 | 14 | confirm | yes | |
| 9 | 66 | 59 | 7 | confirm | yes | |
| 10 | 75 | 56 | 19 | confirm | yes | |

Watchdog vs confirm: 20 of 20 confirm, 0 watchdog. N9 (commit still running at the bound): not applicable, no rep reached the bound. A4: PASS (20/20 survived). A5b: PASS with the hook (second close during a held quitting window did not exit early). Caveat: the save loop wrote the edit to store2 at edit time in a control (store file times equal the edit click second), so survival here does not separate the handshake's covering commit from the loop's own write; P0 (pre-fix WM_CLOSE comparison) was declined and is NOT RUN.

## P3b (A3b)
Source: out\p3b.txt. Synthetic file `...\pc\data\synthetic-p3b.risum` (text "SYNTHETIC-NOT-A-REAL-RISUM").
| Step | Observation |
|---|---|
| Control, not quitting: second instance with the file path | second exit +47 ms; page listener saw `risu-launch-inputs` at +40 ms (listener works); state quitting:false |
| P3b: quit with 3 s hold, second instance with the file at +1018 ms | second instance exit +26 ms; first instance still alive then; first exit +3040 ms; probes show only `desktop_quit_confirm` and `quit-requested`, no `risu-launch-inputs` event |
Result: PASS (with hook). Not independently proven that nothing was queued or granted in Rust (only that no event reached a live page); the file was not opened by the page.

## P4 (A5)
Source: out\p4.txt. Page frozen by `invoke(measure quit); while(Date.now()-s<60000){}` in one evaluate.
- +1505 ms alive, `Tauri Window` hidden; +4834 ms alive; exit at +10021 ms (watchdog). PASS.

## P5 (A6)
Source: out\p5.txt. `plugin:process|restart` over CDP, tray mode on.
| Variant | Observation |
|---|---|
| visible window | old pid 33928 exit +33 ms; new pid 23844, window visible, state pageReady true, trayPresent true |
| hidden in tray first (window hidden confirmed) | old pid 23844 exit +17 ms; new pid 35384, `Tauri Window` visible, state pageReady true, trayPresent true |
PASS both. Restore: `set_prefs(false)`; file `{"closeToTray":false,"version":1}`.

## P6 (A8): NOT RUN
Reason: needs a Hybrid/Task preset on a streaming provider and a slow-streaming reply long enough to span a hidden period. The recipe's mock.mjs can stream but replies at once, and the profile's preset has streaming off; changing the sandbox's streaming setting and a delayed mock was not "easy with the recipe".

## P8
Source: out\p8.txt. Tray mode, hidden (win hidden confirmed), `Page.reload`, polled state at ~15 ms.
- transitions: +78 ms `pageReady=false`, +444 ms `pageReady=true`; window still hidden, process alive. PASS. (Initial `true` not sampled in the new context; it was `true` before the reload.)

## Deviations and notes
1. The A5b and P3b windows are held by a page-side wrapper of `window.fetch` that delays the confirm request by 3 s (`window.__delayConfirm`). Rust logic unchanged; without it the handshake closes in about 50-70 ms and a second launch or close cannot land inside it.
2. Edit-survival does not isolate the handshake (see P3 caveat).
3. `.desktop-shell.json` was created in the profile by `desktop_shell_set_prefs`; final content `{"closeToTray":false,"version":1}`. The prior state (absent) equals defaults.
4. Chat messages of the synthetic character "Synthetic 49" were edited (markers `EDIT-TEST1/2`, `EDIT-RLD*`, `EDIT-CTL6000`, `EDIT-Qnn`, `EDIT-Cnn`) and a few tray/exit runs left the profile's last-opened state changed. Synthetic data only.
5. Observation: calling `desktop_shell_set_prefs(false)` while the window is hidden in tray mode leaves the window hidden with no tray icon (seen after P8, before a later run); a second launch reveals it. Only reachable by CDP here, since a hidden page cannot be clicked.
6. Early P3 rep 1 of the very first trial and the first quit/close runs used a stale survival check (edited message outside the rendered window) and a non-working `__TAURI_INTERNALS__.invoke` wrapper; those were discarded and all P3 rows were rerun. Not reported above except as noted.
7. A7 tray-build-failure and A9-A11, S2/S3 rows: NOT RUN (out of S1 PC scope or native clicks).

## Cleanup
- Every app process I started has exited (no `risuai` process left; checked with Get-Process). PIDs logged in `...\pc\out\pids.txt` (52 lines).
- Scratch worktree removed; the s1shell ticket worktree untouched. Heavy slot A released. Scratch (target, scripts, out) left under `%TEMP%\s1shell\pc`.
- Sandbox profile edits as listed; nothing deleted.
