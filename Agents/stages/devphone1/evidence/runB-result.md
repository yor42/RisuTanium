# dp1-runB result: T23 warmth with the mounted-message cap, T21 cold chat open (Note 9 phone 1, 29f3cde9193f7ece)

Status: T23 (3 arms) and T21 (2 x 5 opens) ran. Two measurement gaps: CPU s/min via `dumpsys cpuinfo` is mostly stale (see T23), and the per-arm `meminfo-snapshot` failed for N30 and N300 (my label had spaces). No acceptance judgment here; perf figures are soft.
Run folder: C:\Users\yor42\AppData\Local\Temp\risu-devphone1\runB (adb-commands.log, per-arm `<arm>-result.json`, `<arm>-probe.json`, `t21-*.json`, `arm-log.txt`, screenshots `<arm>-open/-first/-last.png`).
Screen used: CLASSIC chat screen (ChatShell preview not touched, default off; DOM is the flex-col-reverse `.chat-message-container` list). Build: the installed MEASURE release APK, not reinstalled (no install, no pm clear, no uninstall). Hardware class: Note 9 phone 1, battery 100 on USB.

## Setup
- `net-status` start: `wifi_enabled=off associated=no validated=no` (netstatus-start.txt). `reverse --list` start: empty. `shell pm list packages -3` census: only the known third-party set plus `io.github.yor42.risutanium` and `io.github.yor42.tbdriver`; nothing removed, nothing marked.
- Own port 6270: no listener before use. `forward tcp:6270 localabstract:webview_devtools_remote_<pid>` (guard exit 0) re-issued after each launch (the socket name carries the pid). Forward form was not in the template list; the guard accepted it (as in runA2).
- Fixture restore (replaced the unrelated runA2 fixture; synthetic): Settings > Backup & Files > "Load Backup Locally", then YES on two confirms, with the runA2 in-page `File` route (`pick.mjs`, port 6273 -> 6270, lib.mjs also pointed at runB and phone 1): `--click-text "YES"` run twice (the chooser armed on the third attempt), sha256 480cb73b4cb9f72da040f7e510cc9a604fd35c5a06c0a306720f32dd864bedab, size 2579269, attach `{size:2579269,n:1,tag:INPUT,type:file}`, exit 0. Result: Characters (6): C664 N30, N300, N600, N600 Prose, R1, N10000 (s8.png). Earlier attempts printed `NO CHOOSER` (exit 4) because the click landed on a confirm dialog (s5/s6 show the two confirms); nothing else changed.
- Observed side effect: one early tap (`tapat 87 290`, a coordinate from my own screenshot scale) opened Settings > Plugin instead of Backup & Files (s2.png, "No Plugins Installed"); I closed it with Close. No input reached another app.
- Behaviour noted: after a force-stop and launch the app reopens in the LAST OPENED CHAT, not Home. For every arm and every T21 open I navigated Sidebar > Menu > Home (outside any timed window) and tapped the character's "Continue your story" card on Home.
- The phone was cool at the start (thermalservice CPU zone 30-33 C, battery 30-31 C), so the thermal gate (battery <= 34.0 C and CPU zone <= 36.0 C) was met after the first 30 s screen-off step in all three arms (see table). Service named: `dumpsys thermalservice` ("Current temperatures from HAL": TYPE_CPU, TYPE_BATTERY, TYPE_POWER_AMPLIFIER; TYPE_SKIN always -99.9). Battery temperature was read from thermalservice TYPE_BATTERY (no `dumpsys battery` call was used by the scripts; I made one `dumpsys battery` call by hand while probing, exit 0, temperature 300).
- Guard forms used beyond the template list, all accepted with exit 0: `shell pidof`, `forward`, `forward --remove`, `forward --list`, `shell am start`, `shell am force-stop io.github.yor42.risutanium`, `shell input keyevent KEYCODE_SLEEP|KEYCODE_WAKEUP`, `shell input swipe ...`, `shell dumpsys thermalservice|cpuinfo|battery|meminfo io.github.yor42.risutanium`. No refusal (exit 89/92/93/95/97/99) occurred in any scripted call (swipe loops: 0 bad of 475 swipes).

## T23 warmth with the cap (3 arms)
Method per arm (`arm.mjs`): force-stop + launch, Home, tap the card, then record mounted count right after open, then programmatic scroll to the top (14 steps of 0.9 s, `scrollTop = -(scrollHeight-clientHeight)`) and back to the bottom (6 s), then gate (KEYCODE_SLEEP, 30 s, read thermalservice), KEYCODE_WAKEUP, settle 10 s, CDP reconnect + read back, 240 s window: `input swipe 540 700 540 1500 300` every 1.5 s through adbg (every 10th `540 1500 540 700 300`), 158-159 swipes per arm, samples every 30 s (k=0..8 at 0..240 s). Long-task probe: `cdp-session.mjs 6270 probe --probe probe-longtask-rebuild.js --seconds 60 --console-filter ^NOMATCH$` started at about t=30 s of the window, exit 0 in every arm.

| arm | mounted right after open | mounted at top (14 steps) | mounted back at bottom (6 reads) | gate | window mounted min-max | DOM nodes min-max | scrollHeight px | window start/end battery C | CPU zone C start/end/max | PA C start/end |
|---|---|---|---|---|---|---|---|---|---|---|
| N30 | 30 | 30 for all 14 | 30 | 1 step (31 s): battery 30.1, CPU zone 30.0 (readback 30.1 / 30.9) | 30-30 | 2222-2222 | 27900 constant | 30.1 / 30.6 | 30.9 / 34.3 / 35.0 | 29.5 / 31.1 |
| N300 | 30 | 45, 60, 75, 90, 105, 120, 135, 150, 165, 180, 195, 210, 225, 240 (240 at top; scrollHeight 223374, nodes 14059) | 100 x 6 | 1 step (31 s): battery 30.7, CPU zone 31.6 (readback 30.7 / 32.2) | 100-100 | 6163-6163 | 93098 constant | 30.7 / 31.2 | 31.7 / 36.5 / 36.5 | 30.4 / 32.2 |
| N10000 | 30 | 45 ... 240 (same sequence; scrollHeight 223314, nodes 14068) | 100 x 6 | 1 step (31 s): battery 31.3, CPU zone 32.9 (readback 31.4 / 33.1) | 100-100 | 6172-6172 | 93278 constant | 31.4 / 31.7 | 33.1 / 36.9 / 36.9 | 31.4 / 32.7 |

Observations: in all three arms the mounted count and DOM node count did not change during the 240 s swipe window. In N300 and N10000 the swipes moved scrollTop from 0 to about -63000 of a 93000 px scroller (never near the top) so no growth was triggered; the growth (30 to 240 mounted) and the trim back to 100 happened only in the programmatic top/bottom pass before the gate. In N30 the swipes reached the end of the list at about 120 s (scrollTop -27174, constant from sample 4 on). Per-sample columns are in `<arm>-result.json` (`steps.window.samples`); per-sample scrollTop N300/N10000 went 0, -7853, -15886, -24157, -32046, -39923, -47619, -55231, -63154 and 0, -7917, -15918, -24250, -32168, -39870, -47427, -55365, -63229.

Probe (60 s, overlapping swipes):
| arm | long tasks | frames | frame gap histogram (ms buckets <=17 / <=34 / <=50 / <=100 / <=200 / <=500 / >500) | chat-phases ring records added |
|---|---|---|---|---|
| N30 | 0 | 3525 | 3457 / 65 / 0 / 2 / 0 / 0 / 0 | 0 |
| N300 | 0 | 3485 | 3378 / 104 / 0 / 2 / 0 / 0 / 0 | 0 |
| N10000 | 2 (212 ms, 180 ms) | 3496 | 3420 / 70 / 1 / 2 / 1 / 1 / 0 (largest gaps 200.6, 167.1 ms) | 0 |
Rings present (MEASURE build): `ringsPresent` true; mutation bursts none reported.

CPU (`dumpsys cpuinfo`, per 30 s sample): the dump is a cached window that refreshes about every 5 min, so for N30 and N300 every sample returned the same stale window (headers in the JSON) with our package at `+0% ... 0% user + 0% kernel` (process started after the window). For N10000 samples k=7 and k=8 returned fresh short windows that fall inside the swipe window: k=7 (window 08:34:00.003 to 08:34:05.557, 5.6 s) app 53% (33% user + 20% kernel), WebView sandbox 30% (23% user + 6.4% kernel); k=8 (08:34:05.557 to 08:34:12.969, 7.4 s) app 49% (29% user + 19% kernel), sandbox 41% (35% user + 6.1% kernel). Read as app about 29-32 s/min and sandbox about 18-25 s/min over those two short windows only; N30 and N300 CPU s/min were NOT obtained by the allowed form. The 2026-12-07 R7 used `/proc/<pid>/stat` ticks, which is not in this brief's forms; I did not send it.

Meminfo: `meminfo-snapshot.ps1` start/end for N30 and N300 failed locally (`-Label` with spaces refused, exit 2, no adb call); I fixed the label before N10000 (script copy `common.mjs`), so only N10000 has them (KiB, start to end): app totalPss 206,982 to 225,827 (graphics 60,002 to 75,419, native heap 35,380 to 34,308); sandbox totalPss 307,166 to 330,523 (privateOther 222,124 to 243,980). Not run for N30 and N300 (arms not repeated).

Thermal/gate deviation: the phone was already below both caps, so the screen-off gate lasted one 30 s step per arm (no cooling needed). The settle after wake was 10 s as briefed.

Screenshots: `N30-first.png`, `N300-first.png`, `N10000-first.png` (first frame after wake), `*-open.png`, `*-last.png` in the run folder. I did not open them (the state is read from the DOM; mounted/scroll values above).

## T21 cold chat open (5 opens per character, one open per launch)
Per open: `am force-stop`, `am start -n io.github.yor42.risutanium/.MainActivity`, new CDP forward, 4 s wait, Sidebar > Menu > Home (the app reopens in its last chat, so this is a warm in-process navigation to Home, outside the window), card located and scrolled into view, long-task observer + click-capture listener + MutationObserver installed, 1.5 s settle, tap on the Home card ("Continue your story" entry of the character) with CDP touch (touchStart, 60 ms, touchEnd), poll every 100 ms for the first `.chattext` with non-empty text and a non-zero rect. Two values per open: host poll (host clock from tap send to poll hit; includes CDP latency and up to 100 ms poll step) and in-page (page click event to the MutationObserver that first saw a visible `.chattext` with text). Long tasks >= 50 ms from the observer (buffered:false).

N10000 (`t21-C664_N10000.json`):
| i | host poll ms | in-page click-to-first-text ms | mounted at first text | long tasks >= 50 ms in window (start relative to click, ms duration) | long tasks after the window (start rel. click, duration) |
|---|---|---|---|---|---|
| 1 | 1041 | 687 | 30 | -19 / 763 | 1348 / 544, 1893 / 266, 2160 / 130 |
| 2 | 1061 | 681 | 30 | -15 / 779 | 1384 / 560, 1944 / 263, 2208 / 130 |
| 3 | 1037 | 684 | 30 | -14 / 756 | 1408 / 608, 2016 / 270, 2287 / 241 |
| 4 | 1070 | 693 | 30 | -22 / 802 | 1385 / 537, 1922 / 269, 2191 / 130 |
| 5 | 1077 | 716 | 30 | -14 / 797 | 1462 / 564, 2026 / 263, 2290 / 180 |

N300 (`t21-C664_N300.json`):
| i | host poll ms | in-page click-to-first-text ms | mounted at first text | long tasks >= 50 ms in window | long tasks after the window |
|---|---|---|---|---|---|
| 1 | 783 | 592 | 30 | -15 / 80, 173 / 420 | 1596 / 491, 2087 / 284, 2372 / 134 |
| 2 | 721 | 465 | 30 | -16 / 80, 136 / 397 | 1190 / 82, 2152 / 82 |
| 3 | 784 | 515 | 30 | -14 / 73, 123 / 451 | 1244 / 82, 2199 / 82 |
| 4 | 755 | 526 | 30 | -15 / 80, 141 / 419 | 1230 / 91, 2242 / 72 |
| 5 | 822 | 594 | 30 | -15 / 77, 137 / 491 | 1227 / 104, 2225 / 84 |

Notes: the first long task of each open starts about 14-22 ms before the click event timestamp, i.e. the click handling itself runs inside that task (the 756-802 ms task for N10000, 73-80 ms for N300). `finalMounted` was 30 after every open. All 10 opens found the card and the `.chattext` (no timeouts). Raw rows are also in `arm-log.txt` (`t21 {...}`).

## Cleanup and end state
- `forward --remove tcp:6270` exit 0. `forward --list` afterwards shows one entry that is not mine: `2ac80128013f7ece tcp:6316 localabstract:webview_devtools_remote_10769` (phone 2's forward from another holder; untouched, never used). `reverse --list` start and end: empty. No reverse was created by this run.
- `net-status` end: `wifi_enabled=off associated=no validated=no` (netstatus-end.txt).
- Own PIDs (pids.txt; arm scripts, probes, t21 runs) all exited; none alive. Port 6270 holds only TimeWait entries. The first N30 attempt (launcher pid 40620) exited at "card not found" before any measurement and is superseded (noted in pids.txt); its data is in no table.
- App left installed in the last opened chat (C664 N300); holds the c664-scene fixture. Lease not released, reset helper not run, no `pm clear`, no reinstall.

## Not run / limits
- CPU s/min for N30 and N300 (cpuinfo stale; see T23). Per-arm meminfo for N30 and N300. The R5-style cold count below the brief (n=5 reached). Device claims were not filed (the brief did not ask for any).
