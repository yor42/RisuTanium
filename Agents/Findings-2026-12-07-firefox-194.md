# Findings 2026-12-07: #194 (CHORE-212) Firefox on Android, full backup from the Node-served web build, debugger off

Record only. No application code changed. Ticket session `claude/194-firefox`, MC block 8950 to 8959 (`Agents/mc/194-firefox.md`). Maintainer ruling 2026-12-07: stage this run. Rows below state what was observed; nothing here is a PASS or FAIL beyond what a row says.

## Plain statement

On the fork build (`origin/main` `5c6e63327`, web build plus Node server), on phone 2 (Note 9, SM-N960N, Firefox 160.0), with no Firefox debugger socket and no forward to a Firefox socket, the full backup finished in 3 of 3 attempts: Firefox showed a download prompt, the prompt was accepted, Firefox showed no "Download failed", and a file of about 324.3 MiB (340,059,5xx bytes) was written. The failure of MC-514 did **not** reproduce on this build in this setup. The upstream control was **NOT RUN** (the upstream server could not be seeded), so this run says nothing about whether upstream's build fails debugger-off.

What this run does not cover: a LAN or VPN host address (the page was reached as `127.0.0.1` through `adb reverse`, a secure context), a profile larger than the 335 MB fixture, and the plain "Download file?" prompt answered late (see F2).

## Setup (sources and inputs)

| Item | Value |
|---|---|
| Fork build | `main` at `5c6e63327` (the worktree HEAD; origin/main has since moved), `vite build` of a clean worktree, served by `server/node/server.cjs` on port 6311 (scratch cwd, `dist` junction) |
| Control build | `upstream/main` `7be086964` from local git objects (no fetch), own `pnpm install --frozen-lockfile` (the offline install failed on one missing package, the online install from the npm registry succeeded), built with `VITE_RISU_LEGAL_CONFIGURED=TRUE`, Node server on 6312. Seeding failed; see "Upstream control" |
| Fixture | `synth-bin-gen.mjs --seed 1337 --scale small`, 334,987,396 bytes, sha256 `3aa4cb84d73f41676681456576c5534796754a06d778844cff469adaf43de6ff` (the ticket's "about 137 MB class" does not match this scale; the fixture is 335 MB). Imported into the fork server through the page's own first-screen restore in a scratch Chrome over CDP; library on the phone: "Characters (50)", synthetic names |
| Phone | phone 2, serial `2ac80128013f7ece`, model SM-N960N (read with `getprop`), lease `fx194-r2`, ports 6311 and 6312 reversed with `adb reverse`, removed at the end; Wi-Fi `wifi_enabled=off associated=no validated=no` at start and end |
| Egress belt | both servers ran under a preload that refuses any non-loopback connection; its logs hold only the "loaded" line, no blocked attempt |
| Debugger evidence | read before F1 and before F1b, and again at the end (not before F2): `grep -c firefox-debugger-socket /proc/net/unix` = 0 and `forward --list` empty; the forward list was last empty before F1b, and at the end it showed one forward of another serial (see incidents). Firefox's own "Remote debugging via USB" setting was seen by screenshot in phase B (`B-R0-2.png`): toggle knob left, grey, outline only (appearance of off); it was not changed. In phase A the setting could not be reached (needs a scroll) and was not read |
| Prompt detector | screenshots and a screen recording (`screenrecord`), read as images; no `uiautomator` anywhere. The device clock (`date +%s%N`) brackets each tap |
| Dispatches | the controller caps a dispatch at 30 minutes, so the device work ran as two registered `device-tester` dispatches (`fx194-devA`, `fx194-devB`) under one lease, instead of one dispatch |

Run folder (not in the repository): `%TEMP%\risu-194fx\run` (screenshots, recordings, `adb-commands.log`, `fx194-devA-result.md`, `fx194-devB-result.md`).

## What the fork build does (read from code, not measured)

`src/ts/drive/serverExportWriter.ts` (header comment and `form.action = '/api/export/download'`): when the Node server advertises the streamed export, the page uploads the container bytes to a staging file on the server and, at close, has the browser download the finished file from the server by a form POST. `src/ts/drive/backuplocal.ts` (`pageServerExportAvailable`, then the server export opener) picks this writer, and the writer's header describes no StreamSaver step. StreamSaver stays in `src/ts/exportWriters.ts` as the route used when the server does not advertise the streamed export. So the StreamSaver service-worker stream error of MC-514 is not on this route in the fork build; whether the old failing route is still reachable on some other host configuration was not tested. This is an inference from the source plus the run.

## Rows

### F1: fork, prompt answered at once (attempt 1)
- Steps: library > hamburger > Settings > Backup & Files > "Save Backup Locally" > "Save a backup?" YES.
- YES tap to the app's own "The backup is ready to save. Press OK to start saving it." dialog: the OK tap came 48.7 s after the YES tap (device clock). The app shows progress ("Assets 1 / 1979" ...) in that time.
- In-app OK tap to the Firefox prompt "Download file? (340 MB)", name `local-20261207.bin`, buttons Cancel and Download: first visible in the recording at video t 54.5 s (fading in), fully shown at 55.0 s; the OK tap was at about t 54.2 to 54.7 s. So tap to prompt is about 0.5 s or less, with an uncertainty of about 0.5 s (video zero lags the clock line by 0.3 to 0.5 s). The prompt is a screen-visible prompt, not a time read from `uiautomator`.
- Prompt on screen to the accept tap: about 5.2 s (the tester's own read time).
- After the accept: "Download in progress", the app panel "Write file 9.4 MiB / 324.3 MiB", then "Backup saved" and the Firefox complete check icon, first read in the screenshot of 19:53:27 (still downloading at 19:52:56), i.e. within about 57 s after the accept. No "Download failed".
- File: `local-20261207.bin`, 340,059,595 bytes (the app's own total, 324.3 MiB, is the same size to its display precision).
- Screenshots: `F1-1.png` to `F1-10.png`, `F1-p1.png` to `F1-p6.png`, `F1-ok1.png`, `F1-dl1.png`, `F1-w1.png` to `F1-w3.png`, `F1-final.png`; recording `F1a.mp4`, sheets `F1a-sheet1.png`, `F1a-sheet2.png`, `F1a-fine.png`.

### F1b: fork, answered at once (attempt 2)
- Same steps. YES tap to the app's OK dialog: 59.2 s (device clock between the YES tap and the OK tap).
- The Firefox prompt was a different one: "Download file again? (340 MB), `local-20261207.bin` already exists", buttons "Open existing file", "Download again", "Cancel". The tester had removed the first file with `adb rm`, but Firefox still held the name. First seen in the screenshot 5 to 9 s after the OK tap (not pinned finer; the recording of this row started 11.4 s after the YES tap and was not analysed). "Download again" was tapped about 10.6 s after the OK tap.
- Result: "Backup saved" within about 35 s (first read in the screenshot of 20:00:56), no "Download failed". File `local-20261207(1).bin`, 340,059,596 bytes.
- Screenshots: `B-F1b-1.png`, `B-F1b-p2.png` to `B-F1b-p4.png`, `B-F1b-o1.png`, `B-F1b-o2.png`, `B-F1b-d1.png`, `B-F1b-w1.png`.

### F2: fork, prompt answered late
- Same steps; YES to the app's OK dialog: 69.2 s. The prompt (again the "Download file again?" one, see F1b) was first seen within about 5 s of the OK tap and was seen in the screenshots from 20:02:36 to 20:04:03 (w1, w3 and w6 opened; w2, w4 and w5 not opened); the accept tap came 120 s after the OK tap, about 95 s after first seen. Behind it, the app panel showed "Still working. Large files can take a while." from the first wait screenshot on, progress unchanged at 8.8 MiB / 324.3 MiB.
- After "Download again": progress moved on, "Backup saved" about 36 s later, no "Download failed". File `local-20261207(2).bin`, 340,059,581 bytes.
- Limit: the prompt in this row was the name-collision prompt, not the plain "Download file?" prompt that MC-514's reports describe, so a late answer to the plain prompt was not tested. The three downloaded sizes differ by up to 15 bytes (340,059,595 / 596 / 581); the cause was not checked and each download was not compared byte for byte with a server-side copy.
- No screen recording for F2; clock and screenshots only. Screenshots: `B-F2-1.png`, `B-F2-p1.png` to `B-F2-p3.png`, `B-F2-q0.png`, `B-F2-q1.png`, `B-F2-w1.png` to `B-F2-w6.png`, `B-F2-d1.png`, `B-F2-e1.png`.

### R0: debugger-off check
As listed under "Debugger evidence" above.

### U1, U1b: upstream control, answered at once
**NOT RUN.** The upstream scratch server (6312) was never seeded, so there was no profile to back up. The upstream page needed three things this run did not fully solve: a build-time legal flag (`VITE_RISU_LEGAL_CONFIGURED=TRUE`), a first-run setup link printed only on the server's stdout (`#setup=<token>`). After the rebuild the page stopped at a no-password setup notice, so the restore control was never reached (see `seed-up-result.md` and `seed-up-result2.md` in the run's scratch folder `%TEMP%\risu-194fx`). MC-514's earlier result (upstream's build fails the same way with the debugger attached) stands unchanged and is not re-tested.

## Incidents and disclosures

- (This session's own report, from its `lease-acquire`, `lease-release` and `lease-status` output; no copy of that output is in the run folder.) Phone 1 (`29f3cde9193f7ece`) was granted first by `lease-acquire`; to get phone 2 this session took a second request while holding the first and released phone 1 untouched. The release marked phone 1 `needsReset`; it showed `needsReset false` again at the end of this run, and another holder had it.
- Guard and tool slips: one exit 2 (the `--out` option placed after `--`, corrected to before it), three exit 97 from the tester's own wrapper dropping the command string (nothing reached the device), and one failed first recording of F1b. No allowed form was refused.
- Firefox showed its "Set Firefox as your default browser?" sheet at first launch; dismissed with BACK. Firefox's "Download file again?" prompts in F1b and F2 are a consequence of the tester removing the earlier file by `adb rm`.
- A forward `29f3cde9193f7ece tcp:6272 localabstract:webview_devtools_remote_26255` appeared in the final `forward --list`: another serial, not this run's, untouched.
- `input swipe` was added to the brief for the Firefox settings list in phase B (not in the brief's original form list).
- The device dispatches' pinned-artifact field names the fixture's sha256 and the fork revision (there is no APK in this run).
- The host-side seeding Chrome ran through `launch-chrome.mjs` (blocked-host rules), the egress belt logged nothing, no RisuAI or Realm service was contacted.

## Leftovers

- Upstream control: owed if the maintainer still wants the debugger-off comparison. The smallest route is to drive upstream's own Settings restore after the setup link, or to seed upstream with a smaller backup it already accepts.
- The plain "Download file?" prompt answered late is untested (F2 hit the name-collision prompt); a fresh Firefox download state would test it.
- #194 stays open for the maintainer's decision (this PR is `Refs #194`).
