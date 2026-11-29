STATUS: DV-1011-N5P recorded (observations only, no PASS/FAIL). Rows N5S, F, C NOT RUN (out of this run).

# Summary
Run folder: C:\Users\yor42\AppData\Local\Temp\risu-1011\run-1. Lease dev12-phone; helper `start` was done by the device session; helper `end` run by me at the end: status ok, released=released, needsReset=false, removedHelpers=[]. Result written to slice0-result.md (the brief's findings-slice0.md name was not attempted; the brief's own fallback name was used directly, mention on hand-back).

# Set-up
- Model SM-N960N (serial 2ac80128013f7ece), Android 10, SDK 29. WebView UA: Chrome/156.0.8078.47 (from navigator.userAgent; Browser.getVersion not available via cdp.mjs).
- net-status start: `wifi_enabled=off associated=no validated=no`. Before launch pm clear: same (read at T1, after launch, also off). End: same.
- Battery at start: level 100, USB powered true, AC powered false.
- `reverse --list` at start: empty (exit 0).
- apk-readback: `package=io.github.yor42.risutanium base_apk_sha256=2b44952c...ed88 match=yes`.
- `shell pm clear io.github.yor42.risutanium` -> Success. Launch `am start -n .../.MainActivity` ok. pid0 = 12945.
- CDP: `forward --no-rebind tcp:6311 localabstract:webview_devtools_remote_12945` -> 6311.
- A2 smoke: `typeof window.__risuDiag1011.arm` = "function"; state() = {"arm":"none","wakeLockHeld":false,"fgsRequested":false}.
- diag1011_prepare: dataDir /data/user/0/io.github.yor42.risutanium; dataDirCanonical /data/data/io.github.yor42.risutanium; extCacheDir /storage/emulated/0/Android/data/io.github.yor42.risutanium/cache; fixtureDir .../cache/risu-1011-fixture; sampleDir .../cache/risu-1011; freeBytes 103486820352 (>3.2 GiB).
- Fixture push: 1610612736 bytes in 47.2 s (32.5 MB/s), exit 0. Manifest push exit 0. `sha256sum` on device = b1afca4eabeaf3daaa3ed69abd6e3299a86b855948066692342a20a95220c2ae (equals the brief's value). Manifest ranges: 144.
- Clock offset (PC minus device, ms): T1 read device 1795971417275 / PC 1795971423355 = 6080; T7 read device 1795971679688 / PC 1795971685768 = 6080.
- Screenshot at start: n5p-start.png (app in front, first-run welcome page with an "OK" notice about a new empty profile; not touched).

# Row DV-1011-N5P (runId n5-path-1, arm fgs, MINS 600)
- T1: services before arm: no KeepAliveService (only WebView sandboxed process service). net-status off.
- T2: `arm('fgs')` -> true. dumpsys activity services: `ServiceRecord{9ebbd7e ... .KeepAliveService}`, isForeground=true foregroundId=7421.
- T3 start reply: {"openMs":1,"resolveMs":0,"runId":"n5-path-1","sourceSize":1610612736,"startedWallMs":1795971431536}. pid after start: 12945 (unchanged).
- T4 polls (PC time, state, loopsDone): 01:57:18 running 0; 01:57:33 running 1; 01:57:48 running 3 (loop 4). Reached loopsDone>=3.
- T5 (PC 1795971473689): mWakefulness=Awake; `Wake Locks: size=0` (no risutanium:diag1011 tag); deviceidle mState=ACTIVE mLightState=ACTIVE; KeepAliveService present, isForeground=true. Files: t5-power.txt, t5-deviceidle.txt, t5-services.txt.
- T6: HOME then keyevent 26 sent; PC wall 1795971484192 (device 1795971478112).
- Hidden window length: 200.9 s (hidden dev window 1795971478112 .. 1795971678973). Lease renewed before wake.
- T7 (PC 1795971685053, wake sent): pid 12945 (same as pid0). KeepAliveService present, isForeground=true. mWakefulness=Awake; deviceidle mState=ACTIVE mLightState=ACTIVE; Wake Locks size=5 (partial: *alarm*, a GMS IntentOp, 'Doze' by systemui; no risutanium:diag1011 entry in the three PARTIAL lines my filter printed). Files: t7-*.txt.
- T8: status {sinceLoop:0} read at T7+~2 min: state=running, loop 28, loopsDone 27, rangesDone 3896, files 3896, bytes 29769339313, copyMs 244780, lastProgressWallMs 1795971685845, elapsedWallMs 254399, elapsedMonoMs 254399, elapsedBootMs 254400, suspendedMs 1, passMismatches {}, busy true, verify null (t8-status0.json). `diag1011_samples` via CDP timed out twice (30 s and 120 s, exit 3, nothing returned); fell back to status pages plus the JSONL pull. JSONL pull worked (adb pull of samples-n5-path-1.jsonl): first pull 63779 bytes / 325 lines (samples-n5-path-1.jsonl), final pull 92428 bytes (samples-n5-path-1-final.jsonl; 425 sample records and 45 loop records).
- Cancel sent at PC 1795971862203 (job still running; it had not ended on its own: elapsed ~424 s of the 600 s minSeconds). Cancel reply {"runId":"n5-path-1","state":"running"}; next status: state=cancelled busy=false, loop 46, loopsDone 45, rangesDone 6533, files 6533, bytes 49883079382, copyMs 406554, elapsedWallMs 424726, suspendedMs 0, passMismatches {}, error empty (t8-status-end.json).

# T9 record
- pid before/after: 12945 / 12945 (also at T3 and T7).
- suspendedMs: 1 at T8 read; 0 at end read.
- loopStats: 45 loops in t8-status-end.json (loop fields bytes 1100021776 each, copyMs, deleteMs, startWallMs, endWallMs). Loop 1 (cold, reported apart): copyMs 8829, deleteMs 0, startWallMs 1795971431570, endWallMs 1795971440399.
- deleteMs, loops >= 2: min 319, max 368, mean 329.5.
- Phase rates (loops wholly inside the hidden window by device wall clock): 21 loops (loops 6 to 26): copyMs sum 189977, bytes sum 23100457296, per-loop copyMs min 8894 max 9355. Visible loops before hide (loops 2 to 4, wholly before T6): copyMs sum 27395, bytes sum 3300065328 (loop 5 straddles T6; loop 27 straddles T7: copyMs 9306 and 9273).
- Largest gap between consecutive lastProgressWallMs in the JSONL samples: 1151 ms overall; 1151 ms within the hidden window; largest sample wall spacing 1051 ms; max (wallMs - lastProgressWallMs) in hidden samples 170 ms; 200 samples in the hidden window.
- Job end vs window: the job was running at the window end (state=running at T8 about 175 s after T7); I cancelled it afterwards, so no natural end was observed.

# Cleanup and end state
- diag1011_cleanup {args:{}} -> {"removed":true,"samplesRemoved":1}; arm('none') -> true; state() = {"arm":"none","wakeLockHeld":false,"fgsRequested":false}; KeepAliveService absent after cleanup.
- `dumpsys battery reset` exit 0 (no unplug was done in this row).
- Removed `.../risu-1011-fixture/fixture.bin` and `fixture.manifest.json` (rm -f, exit 0 each); `ls` of fixture.bin: "No such file or directory" (exit 1).
- `forward --remove tcp:6311` exit 0; `forward --list` empty; `reverse --list` empty (no reverse created by this run; none foreign).
- net-status at end: `wifi_enabled=off associated=no validated=no`.
- Helper end: ok, released.

# Deviations
- Screencap: the brief's form `exec-out screencap -p --out <path>` was refused with exit 2 ("--out is an adbg option and goes before --"). Corrected once to `--out <path> -- exec-out screencap -p`, which worked.
- Samples read via CDP hung (timeouts); JSONL pull substituted as the brief permits.
- Result file named slice0-result.md (brief's fallback name).
- Not run in this run: N5S, F, C (variant U, HAND steps not reached).
- No incidents: no exit 89/97/93, no stray input, no keyguard, no foreign reverse.
