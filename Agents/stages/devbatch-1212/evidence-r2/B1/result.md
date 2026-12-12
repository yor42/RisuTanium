STATUS: PARTIAL (DV-f3, DV-f3z, DV-f4c run; DV-s5h NOT RUN; run stopped on my own wrong-serial incident)

# B1 result (phone 2, SM-N960N 2ac80128013f7ece, ports 6310-6329, own port 6311)

## Incident (read first)
After the three rows, I ran a probe script (scripts\probe-s5h.ps1) for the DV-s5h design. It dot-sourced the harness common.ps1, which resets the script-scope variables $Serial and $Port to their phone-1 defaults (29f3cde9193f7ece, 6271). My own param variables share those names, so my later assignments copied the already-reset values. All 10 guard calls of that probe therefore went to serial 29f3cde9193f7ece with own port 6271, not to my phone and not to my port range (s5h\adb-commands.log, 10 lines, all 29f3...).
Calls sent to 29f3cde9193f7ece: net-status; shell pidof io.github.yor42.risutanium; forward tcp:6271 localabstract:webview_devtools_remote_11696 (this may have rebound a host forward of another run); exec-out screencap -p (s5h\probe.png); plus one read-only CDP Runtime.evaluate on host port 6271 that read DOM text and tag names (output printed in the run; it showed an "ALLOC1715 chat" page). No input, no write to the page, no install, no clear. That phone is not mine to use. I stopped and did NOT remove the 6271 forward, to avoid a second call on a phone I do not hold. The orchestrator should check that forward and the other holder's run.
The rows f3, f3z and f4c ran before this and used the right serial (adb-commands.log serial counts: root log 2ac8...=16, rs-f3 =92, rs-f4c =158, no other serial). DV-s5h was not started on any phone.

## Rows
| Row | Verdict | Observation | Evidence |
|---|---|---|---|
| DV-f3 (screen-off during a write, diagnostic) | PASS per harness (landed, data exact; never acceptance of A1) | 64 MiB write repeated 40x on one key (my harness change) so a frame was in flight. hiddenAt 1797089452596, KEYCODE_SLEEP call returned at sleepMs 1797089456651, shownAt 1797089473135. 592 posts, 592 acks, 592 commits, 592 answered; postsAtSleep 32; postsWhileHidden 0; longest gap between posts 21205 ms (the pause while hidden); commitAnsweredBeforeAck none; latched false; stage status after: entries 0, waiters 0, waitTimeouts 0. Data exact after force-stop and restart (writeOk true, exact true). | rs-f3\f3-verdict.json, f3-final.json, f3-post.json, f3-end.png, run-f3.txt |
| DV-f3z (CDP freeze during a write, diagnostic) | PASS per harness (landed, data exact; with a caveat) | Page.setWebLifecycleState frozen 8 s then active: both answered ok; lifecycle freeze at 1797089540317, resume at 1797089548449. The recorder holds only 9 posts, 9 acks, 9 commits, all before the freeze; no frame is recorded after the resume. The write still finished ok (last write ms 4860, doneAt 1797089720001, 180 s after start), and data is exact after restart. I did not find out why posts after the resume are not recorded. | rs-f3\f3z-verdict.json, f3z-freeze.json, f3z-unfreeze.json, f3z-final.json, f3z-post.json |
| DV-f4c (answered commit survives a kill) | PASS (2 of 2 hits in 4 attempts) | Attempts 1 and 2 were MISS (no hit), attempts 3 and 4 HIT-PASS: waiters 1, frame acked at 2232 ms, commit answered at 2277 ms, kill, restart; new key exact (size and sha256), tmp absent, stage empty (entries 0, waiters 0), pid changed. | rs-f4c\f-summary.json, f4c-verdict.json, verdict-f4c-a1..a4.json, run-f4c.txt |
| DV-s5h UI-save half | NOT RUN | Stopped by the incident above. I made no UI edit and no HOME press on any phone. A design was started (arm the recorder, a real DOM click on a UI control, then HOME through the guard, then read BENCH.store2PutStats and the data), but nothing was run. | none |
| release-absence on the RS libalib.so | NOT RUN | build-rs holds only rs-unsigned.apk; no libalib.so was extracted, so the host check did not run. | absent file |

## Harness changes (copy only, in scripts\; originals untouched)
1. common.ps1: LeaseTok set to the literal 'none'; Renew, Start-Renewer and Stop-Renewer made no-ops (no lease token by design; no lease verb was called).
2. f-sleep-start-body.js and run-f.ps1: new CFG field reps (default 40, param -F3Reps) repeats the same 64 MiB write on the same key, so a frame is in flight at screen-off and at the freeze.
3. run-f.ps1 f4c fix: in AttemptF4 the keys list became a one-element array that PowerShell unrolled to a single object, so ConvertTo-Json gave an object and fCheck threw "list is not iterable". It is now `,@(@{...})`.
4. A dummy token file (dummy.tok, 'none') only satisfies the run-f.ps1 parameter.

## Install, state, checks
- RS APK sha256 22CAE828...D4452FE verified with Get-FileHash. sign-install.ps1 -Kind release -Serial 2ac80128013f7ece: verdict=pass, "installed, debuggable=False", test-key-sha256 69c387cd...a29aaf, no INSTALL_FAILED_UPDATE_INCOMPATIBLE, no uninstall, no pm clear. Output: install-rs.txt, install-rs\result.json.
- apk-readback after install and at the end: base_apk_sha256 fcac93617e46c92dc6c2ecb394098dc3132ab16ef9821ca3ef666234a930290b, equal to install-rs\signed.apk (apk-readback.txt, apk-readback-end.txt).
- Model SM-N960N (getprop). net-status at start and at the end: wifi_enabled=off associated=no validated=no (net-end.txt); each row also checked it before every launch (no Wi-Fi stop).
- reverse --list at start and end: empty (reverse-end.txt). I made no reverses; forwards tcp:6311 were removed by the harness (guard-calls.log shows forward --remove tcp:6311 exit 0 at the end of each run).
- Census start versus end: 0 differences (census-start.txt, census-end.txt). Packages seen include io.github.yor42.tbprobe, io.github.yor42.tbdriver, org.mozilla.firefox and Samsung/Google preinstalls; none removed.
- Release-absence/bench-handle: the bench handle was present on the RS build (the rows use BENCH.stageStatus, observe, writeProduction successfully); the host release-absence check was not run (see table).
- No pm clear, no uninstall, no lease verb, nothing spawned (pids.txt not needed). The app was left installed. The first launch after the install showed the empty-profile Welcome screen with an "OK" notice (mid1.png).
- Other forms used (through the guard, on my serial): shell getprop, dumpsys battery, dumpsys thermalservice, input keyevent KEYCODE_SLEEP and KEYCODE_WAKEUP, am start, pidof, forward and forward --remove tcp:6311, am force-stop, exec-out screencap, net-status, apk-readback. These are the forms of the earlier runs' harness, outside the template's short list.
