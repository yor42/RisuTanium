# #1727 row D1: renderer-unresponsive events on a Note 9 (2026-12-13)

Result: NOT MET (inconclusive). The WebView render-process client is installed and the ring and view work (unit tests), but a real unresponsive episode was never recorded as `k=0`.

- Device: Note 9 phone 1 (`29f3cde9193f7ece`, API 29, WebView per the phone), synthetic data, Wi-Fi off, MC-3874 uninstall and reinstall once for a signer mismatch.
- Run 3 (APK `809360eb...1b014`, the pinned build of `050ad6ee8`): a 20 s busy loop over CDP with one tap (and, in a second loop, two taps) wrote only `k=1 n=0` lines into `stalls.cur` (one per loop, at the loop's end), never a `k=0 n=1` line. The forced-legacy launch behaved the same. The app kept running; no RendererLoss lines. The `k=1 n=0` lines are the recorder's output for a responsive callback with no recorded unresponsive episode.
- Run 4 (probe APK `8cedc49b...e99`, the same source plus `Log.i` lines `RendererStallProbe`): the line "client installed" appears at every cold start, and `onRenderProcessUnresponsive` and `onRenderProcessResponsive` were each logged 0 times in three variations (20 s loop plus one tap; 40 s loop plus taps at +3 s and +20 s; 30 s loop plus 8 swipes). `stalls.cur` held the header only.
- Reading: the install path works; whether this WebView reports hangs triggered by a CDP-evaluated busy loop is not established (run 3's responsive-only lines and run 4's zero callbacks disagree, so the trigger is not reproducible). The unresponsive half is unverified on a real phone.

## Runner results, verbatim

### Run 3
STATUS: PARTIAL. D0 ran, D1 ran (INCONCLUSIVE/not met), D4 NOT RUN.

Lease smallfix-n9c, phone 29f3cde9193f7ece, run folder run3. Helper start: ok (census equal, no census difference this time). Wi-Fi off at start and end. Screens: run3\d1-boot.png, d1-legacy.png, d4-main.png, d4-util.png. adb log: run3\adb-commands.log.

## D0
- `getprop ro.build.version.sdk` -> 29 (exit 0).
- Install and hash: done by helper `start --apk --apk-sha256` (status ok; the pinned APK was already installed from the earlier attempt, install exit 0 plus readback exit 0 in the run2 evidence).
- `reverse --list` at start: empty.

## D1 plain cold start
- `am start -S -n .../.MainActivity` ok; pid 25029; screenshot d1-boot.png = the app (Korean welcome wizard, "No saved data was found ... new empty profile" notice, fresh install). Forward tcp:6271 to webview_devtools_remote_25029 ok; cdp title "RisuTanium".
- Loop 1: 20 s busy loop via cdp.mjs (exit 0). ONE `input tap 540 300` (logo area, no input/secret field) at 10:00:13, about 4 s into the loop. After: `ls no_backup/exit-record` = exits.cur losses.cur marks.cur stalls.cur. `cat stalls.cur`:
  ```
  RTXR1 stalls
  c3c06f46 t=1797123637480 e=766613434 p=1 k=1 n=0
  ```
  No k=0 line. pidof 25029 (running). logcat -d -s RendererStall:V RendererLoss:V: only buffer headers, no lines.
- Fallback loop 2 (same process): tap at +2 s and a second tap at +9 s. stalls.cur then:
  ```
  c3c06f46 ... p=1 k=1 n=0
  99919a47 t=1797123672065 e=766648018 p=1 k=1 n=0
  ```
  Still no k=0; a k=1 n=0 line appears once per loop (t about at loop end). pid still 25029, no RendererStall/RendererLoss lines.
- Observation: detection of the unresponsive state (k=0 with n=1) did not appear. Only k=1 n=0 records. Verdict for the PASS criterion (k=0 n=1 then k=1 n>=1): NOT MET, INCONCLUSIVE as to cause (not interpreted).

## D1 forced-legacy cold start
- `am start -S -n ... --ez io.github.yor42.risutanium.FORCE_LEGACY_BRIDGES true` ok, pid 25956, screenshot d1-legacy.png = app wizard. Forward re-made, cdp ok.
- One 20 s loop with one tap at 10:01:45 (+3 s). stalls.cur gained `268e674a t=1797123731322 e=766707276 p=2 k=1 n=0`. No k=0. pidof 25956 running; no RendererStall/RendererLoss logcat lines. Same observation as plain. (No second-tap fallback was run in this mode.)

## Crash record view
Skipped: opening the launcher shortcut needs home-screen navigation, which I did not attempt. Whether a "renderer unresponsive" section is visible is not observed.

## D4
NOT RUN. Started `mock-openai.mjs --port 6270 --tool-call rtprobe` and `mock-reverse.ps1 -Port 6270` (pass). The fresh profile shows the UI-S shell in Korean (wizard skipped via the skip-setup button over CDP click). The recipe needs a custom endpoint, a workspace with an approved script and a chat; I scouted only the Utility tab (d4-util.png: "no workspaces or task presets yet") and did not build the workspace script or the endpoint. The mock log was never written (no request was made). No marks.cur read. This is incomplete effort, not a picker blocker: a dedicated D4 dispatch with the UI path scouted (workspace creation, Scripts section, approval) is needed.

## End
`mock-reverse.ps1 -Remove` pass (rule removed); my following `reverse --remove tcp:6270` returned adb error "listener 'tcp:6270' not found" (exit 1, already removed); `forward --remove tcp:6271` exit 0; `reverse --list` empty; mock process stopped; net-status wifi_enabled=off associated=no validated=no; helper `end`: ok, released, needsReset false, baseline equal. No `device --claim` recorded.

### Run 4

STATUS: D1b ran, three variations. Counts: onRenderProcessUnresponsive 0, onRenderProcessResponsive 0 in all three; "client installed" present at each cold start.

Lease smallfix-n9d, phone 29f3cde9193f7ece, run folder run4. Probe APK SHA-256 8cedc49bf9dc30393b1133a1c0a07b84ef1b4f5047bec9eed7a1c925b7a8ae99; helper `start --apk --apk-sha256`: status ok (no signer error, no uninstall needed). Wi-Fi off at start and end. Raw per-variation logs: run4\v1.txt, v2.txt, v3.txt; driver script ..\smallfix-d1\run4-loop.ps1; adb log run4\adb-commands.log.

Method per variation (script): `am start -S -n .../.MainActivity` (cold, plain), 12 s wait, pidof, forward 6271 to the devtools socket, `logcat -d -s RendererStallProbe:V` before, `cat stalls.cur` before, then `cdp.mjs 6271 -e "(()=>{const t=Date.now()+<ms>;while(Date.now()<t){}})()"` in a background job with `input tap 540 300` or `input swipe 540 1500 540 700 300` at the stated offsets, then after the loop plus 6 s: probe logcat, `logcat -d -s RendererStall:V RendererLoss:V`, `cat stalls.cur`, pidof, forward remove. Times are host clock; device logcat times matched the host clock to the second. The app was on the first-run welcome wizard (fresh profile, empty data).

## V1: 20 s loop, one tap at +3 s
- Start pid 31371; `RendererStallProbe: client installed` at 10:24:34.949 (before the loop). Loop 10:24:38.7 to 10:24:59.5; tap at 10:24:41.7 (+3 s).
- After: probe lines still only "client installed" (onRenderProcessUnresponsive 0, onRenderProcessResponsive 0). RendererStall/RendererLoss: none. stalls.cur: header `RTXR1 stalls` only (0 records). pid 31371 still running.

## V2: 40 s loop, taps at +3 s and +20 s
- Start pid 31759; "client installed" 10:25:25.535. Loop 10:25:29.0 to 10:26:09.3; taps at 10:25:32.0 (+3 s) and 10:25:49.0 (+20 s).
- After: unresponsive 0, responsive 0; no RendererStall/RendererLoss lines; stalls.cur header only; pid 31759 running.

## V3: 30 s loop, 8 swipes (at +3, +5, +7, +9, +11, +13, +15, +17 s)
- Start pid 32035; "client installed" 10:26:33.640. Loop 10:26:37.6 to 10:27:08.1; swipes sent 10:26:40.6 through 10:26:54.6 (all adbg exit 0). `input swipe` is not in template section 2; the coordinator's brief named it and the guard accepted it (exit 0).
- After: unresponsive 0, responsive 0; no RendererStall/RendererLoss lines; stalls.cur header only; pid 32035 running.
- I did not verify that the swipes scrolled anything (no frame during the loop).

## Other observations
- A screencap taken after V3 (run4\v3-after.png, before `end`) is entirely white (blank frame). Not investigated; the lease has been released since, and the app pid was 32035 at the last pidof.
- Cumulative probe log across the run: three "client installed" lines (pids 31371, 31759, 32035), nothing else.
- End: `reverse --list` exit 0 with no entries (none were created), net-status wifi_enabled=off associated=no validated=no, helper `end`: ok, released, needsReset false, baseline equal. No `device --claim` recorded. D4 not run (per brief).
